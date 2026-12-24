import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EngineError, getEngine } from './uci';

/** Um motor de mentira: responde ao que `answers` mandar e fica mudo no resto. */
class FakeWorker {
  static made: FakeWorker[] = [];
  static answers = new Map<string, string[]>();
  onmessage: ((event: { data: string }) => void) | null = null;
  onerror: (() => void) | null = null;
  sent: string[] = [];
  ended = false;
  constructor() {
    FakeWorker.made.push(this);
  }
  postMessage(command: unknown) {
    if (typeof command !== 'string') return;
    this.sent.push(command);
    for (const [start, lines] of FakeWorker.answers) if (command.startsWith(start)) for (const line of lines) queueMicrotask(() => !this.ended && this.onmessage?.({ data: line }));
  }
  terminate() {
    this.ended = true;
  }
}

const works = () => {
  FakeWorker.answers.set('uci', ['uciok']);
  FakeWorker.answers.set('isready', ['readyok']);
  FakeWorker.answers.set('go', ['info depth 1 multipv 1 score cp 20 pv e2e4 e7e5', 'bestmove e2e4']);
};
const codeOf = (promise: Promise<unknown>) => promise.then(() => 'ok', (error: EngineError) => error.code);
const last = () => FakeWorker.made.at(-1)!;

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('Worker', FakeWorker);
  vi.stubGlobal('document', { baseURI: 'http://x.test/' });
  works();
});
afterEach(() => {
  getEngine().destroy(); // cada teste começa com um motor novo
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('motor', () => {
  it('busca e devolve as linhas', async () => {
    const result = await getEngine().search('x', { depth: 1 });
    expect(result).toEqual({ bestmove: 'e2e4', lines: [{ move: 'e2e4', cp: 20, depth: 1, pv: ['e2e4', 'e7e5'] }] });
  });

  it('se o arquivo não vem, avisa em vez de esperar para sempre, e a próxima tentativa usa um motor novo', async () => {
    FakeWorker.answers.clear();
    const [ready, search] = [codeOf(getEngine().ready), codeOf(getEngine().search('x', { depth: 1 }))];
    await vi.advanceTimersByTimeAsync(15_000);
    expect(await ready).toBe('load');
    expect(await search).toBe('load');
    expect(last().ended).toBe(true);
    works();
    expect(await codeOf(getEngine().ready)).toBe('ok');
    expect((await getEngine().search('x', { depth: 1 }))?.bestmove).toBe('e2e4');
  });

  it('motor mudo no meio da busca não segura as buscas seguintes', async () => {
    await getEngine().ready;
    FakeWorker.answers.delete('go');
    const stuck = getEngine();
    const [first, waiting] = [codeOf(stuck.search('x', { depth: 1 })), codeOf(stuck.search('y', { depth: 1 }))];
    await vi.advanceTimersByTimeAsync(35_000);
    expect(await first).toBe('timeout');
    expect(await waiting).toBe('timeout');
    works();
    expect((await getEngine().search('x', { depth: 1 }))?.bestmove).toBe('e2e4');
  });

  it('busca lenta que ainda responde ao "stop" não derruba o motor', async () => {
    await getEngine().ready;
    FakeWorker.answers.delete('go');
    FakeWorker.answers.set('stop', ['bestmove d2d4']);
    const engine = getEngine();
    const search = engine.search('x', { depth: 30 });
    await vi.advanceTimersByTimeAsync(30_000);
    expect((await search)?.bestmove).toBe('d2d4');
    expect(engine.dead).toBe(false);
    FakeWorker.answers.delete('stop');
  });

  it('busca cancelada num motor travado também libera a fila', async () => {
    await getEngine().ready;
    FakeWorker.answers.delete('go');
    const controller = new AbortController();
    const search = codeOf(getEngine().search('x', { depth: 1 }, controller.signal));
    await vi.advanceTimersByTimeAsync(100);
    controller.abort();
    await vi.advanceTimersByTimeAsync(5_000);
    expect(await search).toBe('ok');
    expect(last().ended).toBe(true);
    works();
    expect((await getEngine().search('x', { depth: 1 }))?.bestmove).toBe('e2e4');
  });

  it('motor que morre depois de pronto recusa a busca na hora', async () => {
    await getEngine().ready;
    FakeWorker.answers.delete('go');
    const search = codeOf(getEngine().search('x', { depth: 1 }));
    await vi.advanceTimersByTimeAsync(10);
    last().onerror?.();
    expect(await search).toBe('crash');
  });
});
