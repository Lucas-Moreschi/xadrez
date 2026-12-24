import { createStore, promisifyRequest, type UseStore } from 'idb-keyval';

/**
 * Dados do usuário além das partidas: análises, progresso nas lições, histórico de treino, perfil.
 * Tudo fica no banco local do navegador (IndexedDB), num único "armário" com gavetas por assunto:
 * a chave de cada registro é "gaveta:nome".
 *
 * Cada gravação também anota a hora em que aconteceu. É isso que permite juntar os dados de dois
 * aparelhos depois (fase de contas): vale a versão mais recente de cada registro.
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
const fullKey = (ns: string, key: string) => `${ns}:${key}`;
const range = (ns: string) => IDBKeyRange.bound(`${ns}:`, `${ns}:\uffff`);

export interface Change {
  /** hora da última gravação */
  t: number;
  /** o registro foi apagado */
  del?: boolean;
}

type Listener = (ns: string, key: string) => void;
const listeners = new Set<Listener>();
/** Avisa quando qualquer registro muda (usado pela sincronização e por telas que mostram resumos). */
export function onDataChange(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
const notify = (ns: string, key: string) => {
  for (const listener of [...listeners]) listener(ns, key);
};

export function getData<T>(ns: Namespace, key: string): Promise<T | undefined> {
  return db()('readonly', (s) => promisifyRequest(s.get(fullKey(ns, key)) as IDBRequest<T | undefined>));
}

/** Grava um registro. `stamp` permite gravar com a hora original, ao receber dados de outro aparelho. */
export async function putData<T>(ns: Namespace | 'game', key: string, value: T, stamp = Date.now()): Promise<void> {
  await db()('readwrite', (s) => {
    if (ns !== 'game') s.put(value, fullKey(ns, key));
    s.put({ t: stamp } satisfies Change, fullKey(CHANGES, fullKey(ns, key)));
    return promisifyRequest(s.transaction);
  });
  notify(ns, key);
}

export async function deleteData(ns: Namespace | 'game', key: string, stamp = Date.now()): Promise<void> {
  await db()('readwrite', (s) => {
    if (ns !== 'game') s.delete(fullKey(ns, key));
    s.put({ t: stamp, del: true } satisfies Change, fullKey(CHANGES, fullKey(ns, key)));
    return promisifyRequest(s.transaction);
  });
  notify(ns, key);
}

/** Todos os registros de uma gaveta, como pares [nome, valor]. */
export function listData<T>(ns: Namespace): Promise<Array<[string, T]>> {
  return db()('readonly', async (s) => {
    const [keys, values] = await Promise.all([
      promisifyRequest(s.getAllKeys(range(ns))),
      promisifyRequest(s.getAll(range(ns)) as IDBRequest<T[]>),
    ]);
    return keys.map((key, i) => [String(key).slice(ns.length + 1), values[i]] as [string, T]);
  });
}

/** Registro de alterações: "gaveta:nome" -> hora (e se foi apagado). */
export function listChanges(): Promise<Array<[string, Change]>> {
  return db()('readonly', async (s) => {
    const [keys, values] = await Promise.all([
      promisifyRequest(s.getAllKeys(range(CHANGES))),
      promisifyRequest(s.getAll(range(CHANGES)) as IDBRequest<Change[]>),
    ]);
    return keys.map((key, i) => [String(key).slice(CHANGES.length + 1), values[i]] as [string, Change]);
  });
}

/** Esvazia tudo neste aparelho, inclusive o registro de alterações: nada disto é mandado como apagado para a conta. */
export const wipeData = (): Promise<void> =>
  db()('readwrite', (s) => {
    s.clear();
    return promisifyRequest(s.transaction);
  });

/** Lê, altera e grava um registro numa tacada só. */
export async function updateData<T>(ns: Namespace, key: string, initial: T, change: (current: T) => T): Promise<T> {
  const next = change((await getData<T>(ns, key)) ?? initial);
  await putData(ns, key, next);
  return next;
}
