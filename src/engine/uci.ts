/** Uma das linhas que o motor considerou, do ponto de vista de quem joga. */
export interface EngineLine {
  /** primeiro lance da linha, em formato UCI ("e2e4") */
  move: string;
  /** avaliação em centésimos de peão, se não houver mate à vista */
  cp?: number;
  /** mate em N lances (negativo: quem joga leva mate) */
  mate?: number;
  depth: number;
  /** a linha inteira, em UCI, começando por `move` */
  pv: string[];
}

export interface SearchOptions {
  depth?: number;
  movetime?: number;
  /** quantas linhas diferentes o motor deve devolver */
  multipv?: number;
  /** chamado a cada atualização do motor, com as linhas conhecidas até o momento */
  onUpdate?: (lines: EngineLine[], depth: number) => void;
}

export interface SearchResult {
  bestmove: string;
  /** ordenadas da melhor para a pior */
  lines: EngineLine[];
}

type Listener = (line: string) => void;

/**
 * Conversa com o Stockfish, que roda num Web Worker e fala o protocolo UCI por texto.
 * As buscas entram numa fila: o motor só faz uma por vez.
 */
export class Engine {
  private worker: Worker;
  private listeners = new Set<Listener>();
  private queue: Promise<unknown> = Promise.resolve();
  private searching = false;
  readonly ready: Promise<void>;

  constructor(url: string) {
    this.worker = new Worker(url);
    this.worker.onmessage = (event: MessageEvent) => {
      for (const line of String(event.data).split('\n')) {
        for (const listener of [...this.listeners]) listener(line.trim());
      }
    };
    this.ready = new Promise<void>((resolve, reject) => {
      this.worker.onerror = (event) => reject(new Error(event.message || 'engine failed to load'));
      this.handshake().then(resolve, reject);
    });
  }

  private send(command: string) {
    this.worker.postMessage(command);
  }

  private waitFor(match: (line: string) => boolean): Promise<string> {
    return new Promise((resolve) => {
      const listener: Listener = (line) => {
        if (!match(line)) return;
        this.listeners.delete(listener);
        resolve(line);
      };
      this.listeners.add(listener);
    });
  }

  private async handshake() {
    this.send('uci');
    await this.waitFor((line) => line === 'uciok');
    this.send('isready');
    await this.waitFor((line) => line === 'readyok');
  }

  /**
   * Analisa uma posição. Devolve null se a busca foi cancelada pelo `signal`.
   */
  search(fen: string, options: SearchOptions, signal?: AbortSignal): Promise<SearchResult | null> {
    const run = async (): Promise<SearchResult | null> => {
      await this.ready;
      if (signal?.aborted) return null;

      const byRank = new Map<number, EngineLine>();
      const collect: Listener = (line) => {
        if (!line.startsWith('info ') || !line.includes(' pv ')) return;
        const depth = Number(/ depth (\d+)/.exec(line)?.[1] ?? 0);
        const rank = Number(/ multipv (\d+)/.exec(line)?.[1] ?? 1);
        const score = / score (cp|mate) (-?\d+)/.exec(line);
        const pv = / pv (.+)$/.exec(line)?.[1].split(' ');
        if (!score || !pv || pv.length === 0) return;
        // "upperbound"/"lowerbound" são resultados parciais da busca; a linha completa vem logo depois
        if (/ (upper|lower)bound /.test(line)) return;
        const move = pv[0];
        const value = Number(score[2]);
        byRank.set(rank, score[1] === 'cp' ? { move, cp: value, depth, pv } : { move, mate: value, depth, pv });
        if (options.onUpdate) options.onUpdate(sorted(), depth);
      };
      const sorted = () => [...byRank.entries()].sort((a, b) => a[0] - b[0]).map(([, line]) => line);

      const onAbort = () => this.send('stop');
      signal?.addEventListener('abort', onAbort);
      this.listeners.add(collect);
      this.searching = true;
      try {
        this.send(`setoption name MultiPV value ${options.multipv ?? 1}`);
        this.send(`position fen ${fen}`);
        const limits = [
          options.depth ? `depth ${options.depth}` : '',
          options.movetime ? `movetime ${options.movetime}` : '',
        ].filter(Boolean);
        this.send(`go ${limits.length ? limits.join(' ') : 'depth 12'}`);
        const answer = await this.waitFor((line) => line.startsWith('bestmove'));
        if (signal?.aborted) return null;
        const bestmove = answer.split(' ')[1] ?? '';
        return { bestmove, lines: sorted() };
      } finally {
        this.searching = false;
        this.listeners.delete(collect);
        signal?.removeEventListener('abort', onAbort);
      }
    };
    const result = this.queue.then(run, run);
    this.queue = result.catch(() => undefined);
    return result;
  }

  stop() {
    if (this.searching) this.send('stop');
  }

  destroy() {
    this.worker.terminate();
  }
}

const shared = new Map<string, Engine>();

/**
 * Motores do app, criados na primeira vez que alguém precisa deles.
 * São dois para a análise de uma partida não travar o bot de quem está jogando:
 * "play" (bots, lições, treinos) e "analysis" (revisão de partidas e tabuleiro de análise).
 */
export function getEngine(role: 'play' | 'analysis' = 'play'): Engine {
  let engine = shared.get(role);
  if (!engine) {
    const url = new URL('engine/stockfish-19-lite-single.js', document.baseURI).href;
    engine = new Engine(url);
    shared.set(role, engine);
  }
  return engine;
}
