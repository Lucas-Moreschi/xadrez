import { vi } from 'vitest';

// Banco do navegador de mentira, só para os testes: o suficiente do IndexedDB para o idb-keyval e src/storage.
// Como no de verdade, uma transação de escrita só começa quando a anterior terminou, e guarda cópias dos valores.

type Tables = Map<string, unknown>;
class Range {
  constructor(
    public lower: string,
    public upper: string,
  ) {}
  has = (key: string) => key >= this.lower && key <= this.upper;
}

interface Request {
  result?: unknown;
  error?: unknown;
  onsuccess?: () => void;
  onerror?: () => void;
}

export interface FakeDb {
  /** as próximas leituras (ou gravações) falham com este erro */
  failReads: number;
  failWrites: Error | null;
  tables: Map<string, Tables>;
}

/** Instala um banco vazio em `indexedDB`. Importe os módulos de src/storage depois disto. */
export function installFakeDb(): FakeDb {
  const control: FakeDb = { failReads: 0, failWrites: null, tables: new Map() };
  const queues = new Map<string, Promise<void>>();
  // No Windows, setTimeout(0) leva uns 15 ms; com milhares de operações os testes ficariam lentos.
  const { port1, port2 } = new MessageChannel();
  const queue: Array<() => void> = [];
  port1.onmessage = () => queue.shift()?.();
  const later = (work: () => void) => {
    queue.push(work);
    port2.postMessage(0);
  };

  const transaction = (name: string, mode: string) => {
    const table = control.tables.get(name)!;
    const tx: { oncomplete?: () => void; onabort?: () => void; error?: unknown; objectStore?: () => unknown } = {};
    const waiting: Array<() => void> = [];
    let finish = () => {};
    const before = mode === 'readwrite' ? (queues.get(name) ?? Promise.resolve()) : Promise.resolve();
    if (mode === 'readwrite') queues.set(name, new Promise((resolve) => (finish = resolve)));
    const undo = new Map(table);
    const step = () => {
      const next = waiting.shift();
      if (next) {
        next();
        later(step);
        return;
      }
      if (mode === 'readwrite' && control.failWrites && dirty) {
        table.clear();
        for (const [key, value] of undo) table.set(key, value);
        tx.error = control.failWrites;
        tx.onabort?.();
      } else tx.oncomplete?.();
      finish();
    };
    let dirty = false;
    void before.then(() => {
      undo.clear();
      for (const [key, value] of table) undo.set(key, value);
      later(step);
    });
    const ask = (work: () => unknown, reads = true): Request => {
      const request: Request = {};
      if (!reads) dirty = true;
      waiting.push(() => {
        if (reads && control.failReads > 0) {
          control.failReads -= 1;
          request.error = new Error('conexão perdida');
          request.onerror?.();
          return;
        }
        request.result = work();
        request.onsuccess?.();
      });
      return request;
    };
    const sorted = (range?: Range) => [...table.keys()].filter((key) => !range || range.has(key)).sort();
    const s = {
      transaction: tx,
      get: (key: string) => ask(() => structuredClone(table.get(key))),
      put: (value: unknown, key: string) => {
        const copy = structuredClone(value);
        return ask(() => table.set(key, copy), false);
      },
      delete: (key: string | Range) => ask(() => (key instanceof Range ? sorted(key) : [key]).forEach((one) => table.delete(one)), false),
      clear: () => ask(() => table.clear(), false),
      getAll: (range?: Range) => ask(() => sorted(range).map((key) => structuredClone(table.get(key)))),
      getAllKeys: (range?: Range) => ask(() => sorted(range)),
    };
    tx.objectStore = () => s;
    return tx;
  };

  vi.stubGlobal('IDBKeyRange', { bound: (lower: string, upper: string) => new Range(lower, upper) });
  vi.stubGlobal('indexedDB', {
    open: (database: string) => {
      const request: Request & { onupgradeneeded?: () => void } = {};
      if (!control.tables.has(database)) control.tables.set(database, new Map());
      later(() => {
        request.result = { createObjectStore: () => undefined, transaction: (_store: string, mode: string) => transaction(database, mode) };
        request.onupgradeneeded?.();
        request.onsuccess?.();
      });
      return request;
    },
  });
  return control;
}

/** localStorage de mentira. */
export function installFakeStorage(): Map<string, string> {
  const items = new Map<string, string>();
  vi.stubGlobal(
    'localStorage',
    new Proxy(
      {
        getItem: (key: string) => items.get(key) ?? null,
        setItem: (key: string, value: string) => void items.set(key, String(value)),
        removeItem: (key: string) => void items.delete(key),
      } as Record<string, unknown>,
      { ownKeys: () => [...items.keys()], getOwnPropertyDescriptor: () => ({ enumerable: true, configurable: true }) },
    ),
  );
  return items;
}
