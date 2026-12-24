import { deleteData, getData, listChanges, onDataChange, putData, wipeData, type Namespace } from '../storage/data';
import { deleteGame, getGame, saveGame, wipeGames, type SavedGame } from '../storage/games';
import { reloadProfile } from '../storage/profile';
import { apiJson, getSession, onSessionChange, setSession } from './api';

// Sincronização entre aparelhos: manda o que mudou aqui desde a última vez e recebe o que mudou nos outros.
// Em conflito vale a alteração mais recente (o servidor decide pelo horário).

const STATE_KEY = 'xadrez.sync';
/** cada pedido leva no máximo isto, para caber nos limites do servidor */
const BATCH = 400;
const BATCH_CHARS = 500_000;
/** o servidor não guarda valores maiores que isto */
const MAX_VALUE = 400_000;

interface SyncState {
  user: string;
  /** até onde já recebemos do servidor */
  cursor: number;
  /** horário da alteração local mais recente já enviada */
  pushed: number;
  at: number;
}

interface WireChange {
  k: string;
  t: number;
  v?: unknown;
  del?: boolean;
}

function readState(): SyncState | null {
  try {
    const saved = JSON.parse(localStorage.getItem(STATE_KEY) ?? 'null') as SyncState | null;
    return saved && typeof saved.user === 'string' ? saved : null;
  } catch {
    return null; // estado ilegível: começa do zero
  }
}

const fresh = (user: string): SyncState => ({ user, cursor: 0, pushed: 0, at: 0 });

function loadState(user: string): SyncState {
  const saved = readState();
  return saved?.user === user ? saved : fresh(user);
}

/** De que outra conta são os dados deste aparelho, se forem de alguma. A última conta sincronizada aqui é a dona. */
export function otherOwner(user: string): string | null {
  const owner = readState()?.user;
  return owner && owner !== user ? owner : null;
}

/** Quantas mudanças deste aparelho ainda não chegaram à conta dona dele. */
export async function unsent(): Promise<number> {
  const pushed = readState()?.pushed ?? 0;
  return (await listChanges()).filter(([, change]) => change.t > pushed).length;
}

/** A pessoa escolheu juntar os dados daqui com esta conta: ela passa a ser a dona. */
export const adoptDevice = (user: string) => localStorage.setItem(STATE_KEY, JSON.stringify(fresh(user)));

/** O que não é da pessoa, e sim do aparelho. */
const DEVICE_KEYS = new Set(['xadrez.ajustes', 'xadrez.barra', 'xadrez.ajudas']);

/** Apaga daqui os dados da conta, sem apagar nada no servidor. Depois é preciso recarregar a página. */
export async function wipeDevice(): Promise<void> {
  setSession(null);
  // Uma sincronização pela metade gravaria de novo o que acabou de ser apagado.
  await running?.catch(() => undefined);
  await wipeData();
  await wipeGames();
  for (const key of Object.keys(localStorage)) if (key.startsWith('xadrez.') && !DEVICE_KEYS.has(key)) localStorage.removeItem(key);
}

export const lastSync = (): number => {
  const session = getSession();
  return session ? loadState(session.name).at : 0;
};

const split = (k: string): [string, string] => {
  const cut = k.indexOf(':');
  return [k.slice(0, cut), k.slice(cut + 1)];
};

interface SyncReply {
  cursor: number;
  accepted: number;
  /** ainda há mudanças para buscar */
  more?: boolean;
  changes: WireChange[];
}

const exchange = (since: number, changes: WireChange[]) => apiJson<SyncReply>('sync', { body: { since, changes } });

let running: Promise<{ sent: number; received: number }> | null = null;
let applying = false;

const syncListeners = new Set<() => void>();
/** Avisa quando uma rodada termina, inclusive as automáticas. */
export function onSync(listener: () => void): () => void {
  syncListeners.add(listener);
  return () => syncListeners.delete(listener);
}

async function run(): Promise<{ sent: number; received: number }> {
  const session = getSession();
  if (!session) return { sent: 0, received: 0 };
  // Dados de outra conta: nada sai daqui até a pessoa dizer o que fazer com eles.
  if (otherOwner(session.name)) return { sent: 0, received: 0 };
  let state = loadState(session.name);
  const local = await listChanges();
  const localTime = new Map(local.map(([k, change]) => [k, change.t]));
  const pending = local.filter(([, change]) => change.t > state.pushed).sort((a, b) => a[1].t - b[1].t);
  let sent = 0;
  let received = 0;

  // Primeira vez desta conta neste aparelho: o perfil que já existe na conta vale mais que o recém-criado aqui,
  // mesmo sendo mais antigo. Sem isso, abrir o app num celular novo antes de entrar apagaria os ratings.
  const firstTime = state.cursor === 0;

  const apply = async (changes: WireChange[]) => {
    applying = true;
    try {
      for (const change of changes) {
        if (firstTime && change.k === 'profile:me' && !change.del) {
          await putData('profile', 'me', change.v, Math.max(change.t, localTime.get(change.k) ?? 0) + 1);
          received += 1;
          continue;
        }
        if ((localTime.get(change.k) ?? 0) >= change.t) continue;
        const [ns, key] = split(change.k);
        if (ns === 'game') {
          if (change.del) await deleteGame(key, change.t);
          else if (change.v) await saveGame(change.v as SavedGame, change.t);
        } else if (change.del) await deleteData(ns as Namespace, key, change.t);
        else await putData(ns as Namespace, key, change.v, change.t);
        received += 1;
      }
    } finally {
      applying = false;
    }
  };

  if (firstTime) {
    const profile = pending.find(([k]) => k === 'profile:me');
    let reply: SyncReply;
    do {
      reply = await exchange(state.cursor, []);
      await apply(reply.changes);
      state = { ...state, cursor: reply.cursor };
      if (profile && pending.includes(profile) && reply.changes.some((change) => change.k === 'profile:me')) pending.splice(pending.indexOf(profile), 1);
    } while (reply.more);
  }

  let index = 0;
  let more = false;
  do {
    const changes: WireChange[] = [];
    let size = 0;
    let last = state.pushed;
    for (; index < pending.length && changes.length < BATCH; index++) {
      const [k, change] = pending[index];
      if (change.del) changes.push({ k, t: change.t, del: true });
      else {
        const [ns, key] = split(k);
        const value = ns === 'game' ? await getGame(key) : await getData(ns as Namespace, key);
        const length = value === undefined ? 0 : JSON.stringify(value).length;
        if (size > 0 && size + length > BATCH_CHARS) break;
        size += length;
        if (value !== undefined && length <= MAX_VALUE) changes.push({ k, t: change.t, v: value });
      }
      last = change.t;
    }
    // Se a próxima mudança tem o mesmo horário da última enviada, a marca fica antes dela para não a perder numa interrupção.
    if (index < pending.length && pending[index][1].t === last) last -= 1;
    const reply = await exchange(state.cursor, changes);
    await apply(reply.changes);
    sent += reply.accepted;
    more = reply.more === true;
    state = { ...state, cursor: reply.cursor, pushed: last, at: Date.now() };
    localStorage.setItem(STATE_KEY, JSON.stringify(state));
  } while (index < pending.length || more);

  if (received > 0) await reloadProfile();
  for (const listener of [...syncListeners]) listener();
  return { sent, received };
}

/** Sincroniza agora. Chamadas simultâneas compartilham a mesma rodada. */
export function syncNow(): Promise<{ sent: number; received: number }> {
  running ??= run().finally(() => {
    running = null;
  });
  return running;
}

/** Liga a sincronização automática: ao abrir, ao entrar na conta e pouco depois de cada alteração. */
export function startAutoSync(): void {
  let timer: number | undefined;
  const soon = (delay: number) => {
    if (!getSession()) return;
    window.clearTimeout(timer);
    timer = window.setTimeout(() => void syncNow().catch(() => undefined), delay);
  };
  onDataChange(() => {
    if (!applying) soon(15_000);
  });
  onSessionChange(() => soon(200));
  window.addEventListener('online', () => soon(1000));
  soon(2000);
}
