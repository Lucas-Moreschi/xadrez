import { correctNow, setServerTime } from '../storage/clock';
import {
  confirmSent,
  dropChange,
  forgetAccount,
  getData,
  listChanges,
  markSending,
  notifyMany,
  onDataChange,
  receiveData,
  splitKey,
  tellTabsWiped,
  wipeData,
  type Change,
  type Namespace,
  type Outgoing,
  type Remote,
} from '../storage/data';
import { getGame, receiveGame, wipeGames } from '../storage/games';
import { ApiError, apiJson, getSession, onSessionChange, setSession, type Session } from './api';

// Sincronização entre aparelhos: busca o que mudou na conta, junta com o que mudou aqui (storage/merge.ts) e manda o resultado.
// O servidor recusa o que foi feito em cima de uma versão que este aparelho ainda não viu, então nada é apagado sem querer.
// Uma mudança só deixa de estar pendente quando o servidor confirma que a guardou.

const STATE_KEY = 'xadrez.sync';
/** cada pedido leva no máximo isto, para caber nos limites do servidor */
const BATCH = 400;
const BATCH_CHARS = 500_000;
/** o servidor não guarda valores maiores que isto */
const MAX_VALUE = 400_000;
/** quantas vezes o mesmo registro é mandado numa rodada, se outro aparelho estiver mudando o mesmo */
const MAX_TRIES = 4;

interface SyncState {
  /** 2: cada mudança tem a própria confirmação. Sem isto, é de antes: baixa tudo de novo uma vez para conferir. */
  v?: 2;
  user: string;
  /** qual conta é, mesmo que outra seja criada depois com o mesmo nome */
  account?: string;
  /** até onde já recebemos do servidor */
  cursor: number;
  /** ainda na primeira vez desta conta aqui */
  first?: boolean;
  at: number;
}

function readState(): SyncState | null {
  try {
    const saved = JSON.parse(localStorage.getItem(STATE_KEY) ?? 'null') as SyncState | null;
    return saved && typeof saved.user === 'string' ? saved : null;
  } catch {
    return null; // estado ilegível: começa do zero
  }
}
const saveState = (state: SyncState) => localStorage.setItem(STATE_KEY, JSON.stringify(state));

function loadState(user: string): SyncState {
  const saved = readState();
  if (saved?.user !== user) return { v: 2, user, cursor: 0, first: true, at: 0 };
  return saved.v === 2 ? saved : { v: 2, user, cursor: 0, at: saved.at ?? 0 };
}

/** De que outra conta são os dados deste aparelho, se forem de alguma. A última conta sincronizada aqui é a dona. */
export function otherOwner(user: string): string | null {
  const owner = readState()?.user;
  return owner && owner !== user ? owner : null;
}

/** Quantas mudanças deste aparelho ainda não chegaram à conta dona dele; null quando não dá para saber. */
export async function unsent(): Promise<number | null> {
  const waiting = (await listChanges()).filter(([, change]) => !change.ok).length;
  const state = readState();
  return waiting > 0 && state && state.v !== 2 ? null : waiting;
}

/** Uma aba por vez sincroniza ou apaga os dados. */
const alone = <T>(work: () => Promise<T>): Promise<T> =>
  typeof navigator !== 'undefined' && navigator.locks ? (navigator.locks.request('xadrez-sync', work) as Promise<T>) : work();

/** A pessoa escolheu juntar os dados daqui com esta conta: ela passa a ser a dona. */
export const adoptDevice = (user: string): Promise<void> =>
  alone(async () => {
    await forgetAccount();
    saveState({ v: 2, user, cursor: 0, first: true, at: 0 });
  });

/** A conta foi apagada: os dados daqui ficam sem dona, prontos para irem inteiros para outra. */
export const releaseDevice = (): Promise<void> =>
  alone(async () => {
    await forgetAccount();
    localStorage.removeItem(STATE_KEY);
  });

/** O que não é da pessoa, e sim do aparelho. */
const DEVICE_KEYS = new Set(['xadrez.ajustes', 'xadrez.barra', 'xadrez.ajudas', 'xadrez.relogio']);

/** Apaga daqui os dados da conta, sem apagar nada no servidor. Depois é preciso recarregar a página. */
export async function wipeDevice(): Promise<void> {
  setSession(null);
  // Uma sincronização pela metade gravaria de novo o que acabou de ser apagado.
  await running?.catch(() => undefined);
  await alone(async () => {
    await wipeData();
    await wipeGames();
    for (const key of Object.keys(localStorage)) if (key.startsWith('xadrez.') && !DEVICE_KEYS.has(key)) localStorage.removeItem(key);
  });
  tellTabsWiped();
}

export const lastSync = (): number => {
  const session = getSession();
  return session ? loadState(session.name).at : 0;
};

interface Reply {
  now: number;
  account: string;
  cursor: number;
  /** ainda há mudanças para buscar */
  more: boolean;
  /** o que a conta tem agora igual ao que foi mandado */
  saved: string[];
  changes: Array<Remote & { k: string }>;
}

export interface SyncResult {
  sent: number;
  received: number;
  /** grandes demais para a conta: ficam só neste aparelho */
  tooBig: number;
}
const NOTHING: SyncResult = { sent: 0, received: 0, tooBig: 0 };

async function exchange(session: Session, since: number, changes: readonly Outgoing[]): Promise<Reply> {
  const start = Date.now();
  const reply = await apiJson<Reply>('sync', { body: { v: 2, since, changes }, session });
  if (!Array.isArray(reply.saved)) throw new ApiError(0, 'offline'); // servidor de antes desta versão
  // Saiu ou trocou de conta enquanto o pedido estava no caminho: esta resposta não é mais daqui.
  if (getSession()?.token !== session.token) throw new ApiError(401, 'login');
  setServerTime(reply.now, start, Date.now());
  return reply;
}

async function run(): Promise<SyncResult> {
  const session = getSession();
  // Dados de outra conta: nada sai daqui até a pessoa dizer o que fazer com eles.
  if (!session || otherOwner(session.name)) return NOTHING;
  let state = loadState(session.name);
  let sent = 0;
  const received = new Set<string>();

  const apply = async (reply: Reply) => {
    for (const { k, ...remote } of reply.changes) {
      const [ns, id] = splitKey(k);
      // Na primeira vez vale mais o que já existe na conta: o que há aqui pode ser só o começo de um aparelho novo.
      const changed = ns === 'game' ? await receiveGame(id, remote) : await receiveData(k, remote, state.first ? 'remote' : undefined);
      if (changed) received.add(k);
    }
    state = { ...state, account: reply.account, cursor: reply.cursor };
    saveState(state);
  };
  const pull = async () => {
    for (let more = true; more; ) {
      const reply = await exchange(session, state.cursor, []);
      if (state.account && state.account !== reply.account) {
        // A conta foi apagada e criada de novo com o mesmo nome: a nova ainda não tem nada do que há aqui.
        await forgetAccount();
        state = { ...state, account: reply.account, cursor: 0 };
        continue;
      }
      await apply(reply);
      more = reply.more;
    }
  };

  const tries = new Map<string, number>();
  const tooBig = new Set<string>();
  /** o próximo lote de mudanças pendentes, até o tamanho que cabe num pedido */
  const nextBatch = async (): Promise<Outgoing[]> => {
    const pending = (await listChanges())
      .filter(([k, change]) => !change.ok && !tooBig.has(k) && (tries.get(k) ?? 0) < MAX_TRIES)
      .sort((a, b) => (tries.get(a[0]) ?? 0) - (tries.get(b[0]) ?? 0) || a[1].t - b[1].t);
    const batch: Outgoing[] = [];
    let size = 0;
    for (const [k, change] of pending) {
      if (batch.length === BATCH) break;
      const item = await outgoing(k, change);
      if (!item) continue;
      const length = item.del ? 0 : JSON.stringify(item.v).length;
      if (length > MAX_VALUE) {
        tooBig.add(k);
        continue;
      }
      if (size > 0 && size + length > BATCH_CHARS) break;
      size += length;
      batch.push(item);
    }
    return batch;
  };

  try {
    await pull();
    if (state.first) {
      state = { ...state, first: undefined };
      saveState(state);
    }
    for (let batch = await nextBatch(); batch.length > 0; batch = await nextBatch()) {
      for (const { k } of batch) tries.set(k, (tries.get(k) ?? 0) + 1);
      await markSending(batch);
      const reply = await exchange(session, state.cursor, batch);
      const saved = new Set(reply.saved);
      await confirmSent(batch.filter(({ k }) => saved.has(k)));
      sent += saved.size;
      await apply(reply);
      if (reply.more) await pull();
    }
    state = { ...state, at: correctNow() };
    saveState(state);
  } finally {
    // Mesmo pela metade, o que já chegou aparece nas telas.
    if (received.size > 0) notifyMany(received, 'account');
  }
  return { sent, received: received.size, tooBig: tooBig.size };
}

async function outgoing(k: string, change: Change): Promise<Outgoing | null> {
  if (change.del) return { k, t: change.t, del: true };
  const [ns, id] = splitKey(k);
  const v = ns === 'game' ? await getGame(id) : await getData(ns as Namespace, id);
  if (v !== undefined) return { k, t: change.t, v };
  await dropChange(k); // anotação de algo que não existe mais
  return null;
}

let running: Promise<SyncResult> | null = null;
let trouble = false;

/** A última tentativa de sincronizar falhou, e pode haver progresso só neste aparelho. */
export const syncFailed = (): boolean => trouble;

const syncListeners = new Set<() => void>();
/** Avisa quando uma rodada termina, inclusive as automáticas e as que falham. */
export function onSync(listener: () => void): () => void {
  syncListeners.add(listener);
  return () => syncListeners.delete(listener);
}

/** Sincroniza agora. Chamadas simultâneas compartilham a mesma rodada. */
export function syncNow(): Promise<SyncResult> {
  running ??= alone(run)
    .then(
      (result) => {
        trouble = false;
        return result;
      },
      (error: unknown) => {
        trouble = true;
        throw error;
      },
    )
    .finally(() => {
      running = null;
      for (const listener of [...syncListeners]) listener();
    });
  return running;
}

/** Liga a sincronização automática: ao abrir, ao entrar na conta, ao voltar para o app e pouco depois de cada alteração. */
export function startAutoSync(): void {
  let timer: number | undefined;
  let waiting = false;
  let last = 0;
  const go = () => {
    window.clearTimeout(timer);
    waiting = false;
    last = Date.now();
    syncNow().catch((error: unknown) => {
      // Sem resposta do servidor: tenta de novo daqui a pouco. Outros erros não se resolvem repetindo.
      if (!(error instanceof ApiError) || error.status === 0 || error.status >= 500) soon(120_000);
    });
  };
  const soon = (delay: number) => {
    if (!getSession()) return;
    window.clearTimeout(timer);
    waiting = true;
    timer = window.setTimeout(go, delay);
  };
  onDataChange((_ns, _key, origin) => {
    if (origin === 'here') soon(15_000);
  });
  onSessionChange(() => soon(200));
  window.addEventListener('online', () => soon(1000));
  document.addEventListener('visibilitychange', () => {
    // Saindo do app: manda já o que estava esperando. Voltando: busca o que foi feito em outro aparelho.
    if (document.visibilityState === 'hidden' ? waiting && getSession() : getSession() && Date.now() - last > 30_000) go();
  });
  soon(2000);
}
