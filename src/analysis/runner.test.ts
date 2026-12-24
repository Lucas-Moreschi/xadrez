import { beforeEach, expect, it, vi } from 'vitest';
import { installFakeDb } from '../storage/fakeIndexedDb';
import type { SavedGame } from '../storage/games';

// O motor de mentira: cada busca espera `gate` e responde "tudo igual", ou falha com o erro da vez.
const engine = vi.hoisted(() => ({ fail: null as Error | null, dead: false, searches: 0, gate: Promise.resolve() as Promise<void> }));
vi.mock('../engine/uci', () => {
  class EngineError extends Error {
    code: string;
    constructor(code: string) {
      super(code);
      this.code = code;
    }
  }
  const search = async (_fen: string, _options: unknown, signal?: AbortSignal) => {
    engine.searches += 1;
    await engine.gate;
    if (signal?.aborted) return null;
    if (engine.fail) throw engine.fail;
    return { bestmove: 'a2a3', lines: [{ move: 'a2a3', cp: 0, depth: 12, pv: ['a2a3'] }] };
  };
  return { EngineError, getEngine: () => ({ search, get dead() { return engine.dead; } }) };
});

const game = (id: string): SavedGame => ({ id, createdAt: 1, source: 'import', white: 'Ana', black: 'Beto', result: '*', pgn: '1. e4 e5 *', plies: 2 });
const KEY = 'xadrez.analise.fila';
let local: Map<string, string>;

const load = async () => {
  vi.resetModules();
  return { ...(await import('./runner')), ...(await import('../storage/games')), ...(await import('../engine/uci')) };
};
/** Segura as buscas até alguém chamar a função devolvida. */
const hold = () => {
  let open = () => {};
  engine.gate = new Promise((resolve) => (open = resolve));
  return open;
};

beforeEach(() => {
  installFakeDb();
  local = new Map();
  vi.stubGlobal('localStorage', { getItem: (key: string) => local.get(key) ?? null, setItem: (key: string, value: string) => local.set(key, value), removeItem: (key: string) => local.delete(key) });
  vi.stubGlobal('navigator', {});
  Object.assign(engine, { fail: null, dead: false, searches: 0, gate: Promise.resolve() });
});

it('o lado escolhido durante a análise fica, junto com o resumo dela', async () => {
  const { analysisQueue, saveGame, updateGame, getGame, loadAnalysis } = await load();
  await saveGame(game('a'));
  const open = hold();
  analysisQueue.enqueue(['a']);
  await vi.waitFor(() => expect(engine.searches).toBe(1));
  await updateGame('a', (now) => ({ ...now, userColor: 'b' }));
  open();
  await vi.waitFor(() => expect(analysisQueue.getState().finished).toBe(1));
  const saved = await getGame('a');
  expect(saved?.userColor).toBe('b');
  expect(saved?.accuracy?.w).toBeGreaterThan(90);
  expect(await loadAnalysis('a')).toBeDefined();
});

it('partida apagada durante a análise não volta, nem deixa a análise para trás', async () => {
  const { analysisQueue, saveGame, deleteGame, listGames, loadAnalysis } = await load();
  await saveGame(game('a'));
  const open = hold();
  analysisQueue.enqueue(['a']);
  await vi.waitFor(() => expect(engine.searches).toBe(1));
  await deleteGame('a');
  open();
  await vi.waitFor(() => expect(analysisQueue.getState().current).toBeNull());
  expect(await listGames()).toEqual([]);
  expect(await loadAnalysis('a')).toBeUndefined();
});

it('parar uma partida só não para as outras', async () => {
  const { analysisQueue, saveGame, getGame } = await load();
  for (const id of ['a', 'b', 'c']) await saveGame(game(id));
  const open = hold();
  analysisQueue.enqueue(['a', 'b', 'c']);
  await vi.waitFor(() => expect(engine.searches).toBe(1));
  analysisQueue.cancel('a');
  analysisQueue.cancel('b');
  open();
  await vi.waitFor(() => expect(analysisQueue.getState().finished).toBe(1));
  expect((await getGame('a'))?.accuracy).toBeUndefined();
  expect((await getGame('b'))?.accuracy).toBeUndefined();
  expect((await getGame('c'))?.accuracy).toBeDefined();
  expect(analysisQueue.getState().failed).toEqual({});
});

it('falha aparece, e dá para tentar de novo', async () => {
  const { analysisQueue, saveGame, EngineError } = await load();
  await saveGame(game('a'));
  await saveGame(game('b'));
  await saveGame({ ...game('x'), pgn: 'isto não é uma partida' });
  engine.fail = new EngineError('load');
  engine.dead = true;
  analysisQueue.enqueue(['x', 'a', 'b']);
  await vi.waitFor(() => expect(analysisQueue.getState().failed).toEqual({ x: 'pgn', a: 'engine', b: 'engine' }));
  expect(engine.searches).toBe(1); // sem motor, não insiste partida por partida
  Object.assign(engine, { fail: null, dead: false });
  analysisQueue.retry();
  await vi.waitFor(() => expect(analysisQueue.getState().finished).toBe(2));
  expect(analysisQueue.getState().failed).toEqual({ x: 'pgn' });
});

it('a fila continua depois de fechar e abrir o app', async () => {
  const first = await load();
  for (const id of ['a', 'b']) await first.saveGame(game(id));
  hold();
  first.analysisQueue.enqueue(['a', 'b'], 16);
  await vi.waitFor(() => expect(engine.searches).toBe(1));
  expect(JSON.parse(local.get(KEY)!)).toEqual([['a', 16], ['b', 16]]);
  engine.gate = Promise.resolve();
  const second = await load();
  await second.resumeQueue();
  await vi.waitFor(() => expect(second.analysisQueue.getState().finished).toBe(2));
  expect((await second.loadAnalysis('b'))?.depth).toBe(16);
  expect(local.has(KEY)).toBe(false);
});
