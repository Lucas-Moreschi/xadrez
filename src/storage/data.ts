import { clear, createStore, promisifyRequest, type UseStore } from 'idb-keyval';
import { correctNow } from './clock';
import { keepsBase, merge, same, type Newer } from './merge';
import { protectData, watched } from './space';

/**
 * Dados do usuário além das partidas: análises, progresso nas lições, histórico de treino, perfil.
 * Tudo fica no banco local do navegador (IndexedDB), num único "armário" com gavetas por assunto:
 * a chave de cada registro é "gaveta:nome".
 *
 * Cada gravação também anota a hora e fica marcada como pendente até o servidor confirmar que recebeu.
 * Quando o registro já estava na conta, a versão de lá fica guardada ao lado: é com ela que dois aparelhos
 * juntam o que cada um fez (merge.ts).
 */
export type Namespace =
  | 'analysis' // análise de uma partida, por id da partida
  | 'lesson' // progresso por lição
  | 'review' // fila de revisão espaçada
  | 'puzzle' // histórico de problemas resolvidos
  | 'train' // estado dos outros treinos (aberturas, finais, visualização)
  | 'profile' // ratings, sequência de dias, conquistas, contas de outros sites
  | 'bot' // resultados contra cada bot
  | 'coach'; // explicações do treinador já recebidas (para não pagar duas vezes pela mesma)

let store: UseStore | null = null;
const db = (): UseStore => (store ??= createStore('xadrez-dados', 'kv'));

const CHANGES = '_chg';
const BASES = '_base';
const fullKey = (ns: string, key: string) => `${ns}:${key}`;
const changeKey = (k: string) => fullKey(CHANGES, k);
const baseKey = (k: string) => fullKey(BASES, k);
const range = (ns: string) => IDBKeyRange.bound(`${ns}:`, `${ns}:\uffff`);

export interface Change {
  /** hora da última gravação */
  t: number;
  /** o registro foi apagado */
  del?: boolean;
  /** a conta já tem esta versão; sem isto, falta enviar */
  ok?: boolean;
}

/** A última versão que este aparelho e a conta tinham em comum. */
interface Base {
  v?: unknown;
  /** o que foi mandado e ainda não teve resposta */
  sent?: unknown;
}

// ---------- avisos ----------

/** De onde veio a mudança: desta aba, de outra aba deste aparelho ou da conta. */
export type Origin = 'here' | 'tab' | 'account';
type Listener = (ns: string, key: string, origin: Origin) => void;
const listeners = new Set<Listener>();
/** Avisa quando qualquer registro muda (usado pela sincronização e por telas que mostram resumos). */
export function onDataChange(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
const tell = (ns: string, key: string, origin: Origin) => {
  for (const listener of [...listeners]) listener(ns, key, origin);
};

// As outras abas (e o app instalado) precisam saber o que mudou aqui.
type TabMessage = { ns: string; key: string } | 'wiped';
const tabs = typeof window !== 'undefined' && typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('xadrez') : null;
if (tabs) {
  tabs.onmessage = ({ data }: MessageEvent<TabMessage>) => {
    // Os dados daqui saíram ou são de outra conta: nada do que esta aba tem na memória vale mais.
    if (data === 'wiped') window.location.reload();
    else tell(data.ns, data.key, 'tab');
  };
}
export const tellTabsWiped = () => tabs?.postMessage('wiped' satisfies TabMessage);

const notify = (ns: string, key: string, origin: Origin = 'here') => {
  tell(ns, key, origin);
  tabs?.postMessage({ ns, key } satisfies TabMessage);
};

/** Muitos registros de uma vez: um aviso por assunto, para as telas não recarregarem centenas de vezes. */
export function notifyMany(keys: Iterable<string>, origin: Origin): void {
  const subjects = new Map<string, string>();
  for (const k of keys) {
    const [ns, kind] = k.split(':');
    subjects.set(ns === 'train' ? `${ns}:${kind}` : ns, k);
  }
  for (const k of subjects.values()) notify(...splitKey(k), origin);
}

export const splitKey = (k: string): [ns: string, key: string] => {
  const cut = k.indexOf(':');
  return [k.slice(0, cut), k.slice(cut + 1)];
};

// ---------- ler e gravar ----------

const read = <T>(s: IDBObjectStore, key: string) => promisifyRequest(s.get(key) as IDBRequest<T | undefined>);

/** Uma transação de escrita: ou grava tudo, ou nada. */
const write = <T>(work: (s: IDBObjectStore) => Promise<T>): Promise<T> =>
  watched(
    db()('readwrite', async (s) => {
      const done = promisifyRequest(s.transaction);
      done.catch(() => undefined); // o erro sai pelo `await` lá embaixo, ou por `work`
      const result = await work(s);
      await done;
      return result;
    }),
  );

export function getData<T>(ns: Namespace, key: string): Promise<T | undefined> {
  return db()('readonly', (s) => read<T>(s, fullKey(ns, key)));
}

/** Anota a mudança como pendente. A hora sempre anda para a frente, mesmo com o relógio atrasado. */
async function mark(s: IDBObjectStore, k: string, old: unknown, del: boolean) {
  const last = await read<Change>(s, changeKey(k));
  if (keepsBase(k)) {
    if (del) s.delete(baseKey(k));
    else if (last?.ok && !last.del && old !== undefined) s.put({ v: old } satisfies Base, baseKey(k));
  }
  s.put({ t: Math.max(correctNow(), (last?.t ?? 0) + 1), ...(del ? { del } : {}) } satisfies Change, changeKey(k));
}

/** As partidas ficam em outro banco (games.ts); aqui vai só a anotação de que mudaram. */
export async function markGame(id: string, del = false): Promise<void> {
  await write(async (s) => {
    await mark(s, fullKey('game', id), undefined, del);
    if (del) {
      s.delete(fullKey('analysis', id));
      await mark(s, fullKey('analysis', id), undefined, true);
    }
  });
  if (del) notify('analysis', id);
  else protectData();
  notify('game', id);
}

export async function putData<T>(ns: Namespace, key: string, value: T): Promise<void> {
  const k = fullKey(ns, key);
  await write(async (s) => {
    const old = keepsBase(k) ? await read(s, k) : undefined;
    s.put(value, k);
    await mark(s, k, old, false);
  });
  if (ns === 'lesson' || ns === 'puzzle') protectData();
  notify(ns, key);
}

export async function deleteData(ns: Namespace, key: string): Promise<void> {
  const k = fullKey(ns, key);
  await write(async (s) => {
    s.delete(k);
    await mark(s, k, undefined, true);
  });
  notify(ns, key);
}

/**
 * Lê, altera e grava um registro na mesma transação. `change` devolve um valor novo, sem mexer no que recebeu;
 * se devolver o próprio valor atual, nada é gravado.
 */
export async function updateData<T>(ns: Namespace, key: string, initial: T, change: (current: T) => T): Promise<T> {
  const k = fullKey(ns, key);
  let changed = true;
  const next = await write(async (s) => {
    const old = await read<T>(s, k);
    const now = old ?? initial;
    const value = change(now);
    changed = value !== now;
    if (changed) {
      s.put(value, k);
      await mark(s, k, old, false);
    }
    return value;
  });
  if (changed) notify(ns, key);
  return next;
}

/** Todos os registros de uma gaveta, como pares [nome, valor]. */
export function listData<T>(ns: Namespace): Promise<Array<[string, T]>> {
  return listRange<T>(ns);
}

function listRange<T>(ns: string): Promise<Array<[string, T]>> {
  return db()('readonly', async (s) => {
    const [keys, values] = await Promise.all([
      promisifyRequest(s.getAllKeys(range(ns))),
      promisifyRequest(s.getAll(range(ns)) as IDBRequest<T[]>),
    ]);
    return keys.map((key, i) => [String(key).slice(ns.length + 1), values[i]] as [string, T]);
  });
}

/** Registro de alterações: "gaveta:nome" -> hora, se foi apagado e se a conta já tem. */
export const listChanges = (): Promise<Array<[string, Change]>> => listRange<Change>(CHANGES);

export const getChange = (k: string): Promise<Change | undefined> => db()('readonly', (s) => read<Change>(s, changeKey(k)));

/** Esvazia tudo neste aparelho, inclusive o registro de alterações: nada disto é mandado como apagado para a conta. */
export async function wipeData(): Promise<void> {
  await write(async (s) => {
    s.clear();
  });
  // as contas prontas do Progresso (progress/insights.ts) também saíram destas partidas
  await clear(createStore('xadrez-contas', 'kv')).catch(() => undefined);
}

// ---------- o que a sincronização usa ----------

export interface Remote {
  t: number;
  v?: unknown;
  del?: boolean;
}

/** Um registro que está saindo para a conta, na versão `t`. */
export interface Outgoing extends Remote {
  k: string;
}

/** Guarda o que vai ser mandado: se a resposta se perder no caminho, dá para reconhecer depois que chegou. */
export const markSending = (items: readonly Outgoing[]): Promise<void> =>
  write(async (s) => {
    for (const { k, v, del } of items) {
      if (del || !keepsBase(k)) continue;
      s.put({ ...(await read<Base>(s, baseKey(k))), sent: v } satisfies Base, baseKey(k));
    }
  });

/** A conta confirmou estes registros. O que mudou aqui depois de sair continua pendente, agora em cima do que ela tem. */
export const confirmSent = (items: readonly Outgoing[]): Promise<void> =>
  write(async (s) => {
    for (const { k, t, v, del } of items) {
      const change = await read<Change>(s, changeKey(k));
      if (change?.t === t) {
        s.put({ ...change, ok: true } satisfies Change, changeKey(k));
        s.delete(baseKey(k));
      } else if (keepsBase(k) && !del) s.put({ v } satisfies Base, baseKey(k));
    }
  });

/**
 * Recebe um registro da conta. Se aqui também mudou, junta os dois e o resultado segue pendente.
 * `newer` força quem ganha num desempate; sem ele, vale a hora. Devolve se algo mudou aqui.
 */
export function receiveData(k: string, remote: Remote, newer?: Newer): Promise<boolean> {
  return write(async (s) => {
    const [change, local, known] = [await read<Change>(s, changeKey(k)), await read<unknown>(s, k), await read<Base>(s, baseKey(k))];
    const accept = () => {
      if (remote.del) s.delete(k);
      else s.put(remote.v, k);
      s.put({ t: remote.t, ...(remote.del ? { del: true } : {}), ok: true } satisfies Change, changeKey(k));
      s.delete(baseKey(k));
      return remote.del ? local !== undefined : !same(local, remote.v);
    };
    if (!change || change.ok) return accept();
    if (remote.del || change.del) {
      // Análise de partida apagada não volta. No resto, entre apagar e mudar vale o que aconteceu por último.
      if (remote.del && (change.del || k.startsWith('analysis:') || remote.t >= change.t)) return accept();
      if (!remote.del && remote.t > change.t) return accept();
      s.delete(baseKey(k));
      return false;
    }
    if (local === undefined) return accept();
    const base = known && 'sent' in known && same(known.sent, remote.v) ? known.sent : known?.v;
    const merged = merge(k, base, local, remote.v, newer ?? (change.t > remote.t ? 'local' : 'remote'));
    if (same(merged, remote.v)) return accept();
    s.put(merged, k);
    s.put({ t: Math.max(change.t, remote.t) + 1 } satisfies Change, changeKey(k));
    if (keepsBase(k)) s.put({ v: remote.v } satisfies Base, baseKey(k));
    return !same(local, merged);
  });
}

/** Mudança anotada de um registro que não existe mais: não há o que enviar. */
export const dropChange = (k: string): Promise<void> =>
  write(async (s) => {
    s.delete(changeKey(k));
    s.delete(baseKey(k));
  });

/** Anota o estado de uma partida que veio da conta, se ela não mudou aqui no meio do caminho. */
export const settleGame = (id: string, next: Change, expected: number | undefined): Promise<void> =>
  write(async (s) => {
    const k = changeKey(fullKey('game', id));
    if ((await read<Change>(s, k))?.t === expected) s.put(next, k);
  });

/** Os dados daqui vão para outra conta: tudo volta a ficar pendente, sem versão em comum. */
export const forgetAccount = (): Promise<void> =>
  write(async (s) => {
    const [keys, values] = await Promise.all([promisifyRequest(s.getAllKeys(range(CHANGES))), promisifyRequest(s.getAll(range(CHANGES)) as IDBRequest<Change[]>)]);
    keys.forEach((key, i) => {
      if (values[i].ok) s.put({ t: values[i].t, ...(values[i].del ? { del: true } : {}) } satisfies Change, key);
    });
    s.delete(range(BASES));
  });

/** Junta um registro de uma cópia de segurança ao que existe aqui, sem desfazer progresso. */
export function restoreData(k: string, value: unknown, at: number): Promise<void> {
  return write(async (s) => {
    const [local, change] = [await read<unknown>(s, k), await read<Change>(s, changeKey(k))];
    const merged = local === undefined ? value : merge(k, undefined, local, value, (change?.t ?? 0) >= at ? 'local' : 'remote');
    if (same(local, merged)) return;
    s.put(merged, k);
    await mark(s, k, local, false);
  });
}
