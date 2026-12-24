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

/** Por que o motor parou: não carregou, morreu no meio, ou ficou mudo. */
export class EngineError extends Error {
  constructor(readonly code: 'load' | 'crash' | 'timeout') {
    super(`engine ${code}`);
    this.name = 'EngineError';
  }
}

/** Sem nenhum sinal por este tempo ao abrir, o arquivo do motor não vem. Enquanto baixa, cada pedaço conta como sinal. */
const LOAD_SILENCE = 15_000;
/** Numa busca o motor conta o que vai achando. Calado por este tempo, recebe um "stop". */
const SEARCH_SILENCE = 30_000;
/** Depois do "stop" a resposta é quase imediata. Se não vem, o motor travou. */
const STOP_GRACE = 5_000;

/**
 * Conversa com o Stockfish, que roda num Web Worker e fala o protocolo UCI por texto.
 * As buscas entram numa fila: o motor só faz uma por vez. Um motor que falhou não volta:
 * todas as buscas dele são recusadas na hora, e `getEngine` cria outro.
 */
export class Engine {
  private worker: Worker;
  private listeners = new Set<Listener>();
  private queue: Promise<unknown> = Promise.resolve();
  private searching = false;
  private fail!: (error: EngineError) => void;
  /** nunca resolve: é rejeitada quando o motor para de funcionar */
  private readonly broken: Promise<never>;
  private error: EngineError | null = null;
  private loaded = false;
  private timer: ReturnType<typeof setTimeout> | undefined;
  readonly ready: Promise<void>;

  constructor(url: string) {
    this.broken = new Promise<never>((_, reject) => {
      this.fail = (error) => {
        if (this.error) return;
        this.error = error;
        clearTimeout(this.timer);
        this.listeners.clear();
        this.worker?.terminate();
        reject(error);
      };
    });
    this.broken.catch(() => undefined);
    this.worker = new Worker(url);
    this.worker.onmessage = (event: MessageEvent) => {
      for (const line of String(event.data).split('\n')) {
        for (const listener of [...this.listeners]) listener(line.trim());
      }
    };
    this.worker.onerror = () => this.fail(new EngineError(this.loaded ? 'crash' : 'load'));
    this.ready = Promise.race([this.handshake(), this.broken]);
    this.ready.catch(() => undefined);
  }

  /** Parou de funcionar? Então é preciso outro. */
  get dead(): boolean {
    return this.error !== null;
  }

  private send(command: string) {
    if (!this.error) this.worker.postMessage(command);
  }

  /** Recomeça a contagem do silêncio. */
  private watch(ms: number, onSilence: () => void) {
    clearTimeout(this.timer);
    this.timer = setTimeout(onSilence, ms);
  }

  private waitFor(match: (line: string) => boolean): Promise<string> {
    const answer = new Promise<string>((resolve) => {
      const listener: Listener = (line) => {
        if (!match(line)) return;
        this.listeners.delete(listener);
        resolve(line);
      };
      this.listeners.add(listener);
    });
    return Promise.race([answer, this.broken]);
  }

  private async handshake() {
    const alive = () => this.watch(LOAD_SILENCE, () => this.fail(new EngineError('load')));
    alive();
    // O motor avisa por esta porta cada pedaço do arquivo que chega: internet lenta não é motor quebrado.
    const progress = new MessageChannel();
    progress.port1.onmessage = alive;
    this.worker.postMessage({ progressPort: progress.port2 }, [progress.port2]);
    try {
      this.send('uci');
      await this.waitFor((line) => line === 'uciok');
      alive();
      this.send('isready');
      await this.waitFor((line) => line === 'readyok');
      this.loaded = true;
    } finally {
      clearTimeout(this.timer);
      progress.port1.close();
    }
  }

  /**
   * Analisa uma posição. Devolve null se a busca foi cancelada pelo `signal`.
   * Lança EngineError se o motor não carregou, morreu ou travou; a próxima chamada de `getEngine` traz um novo.
   */
  search(fen: string, options: SearchOptions, signal?: AbortSignal): Promise<SearchResult | null> {
    const run = async (): Promise<SearchResult | null> => {
      await this.ready;
      if (this.error) throw this.error;
      if (signal?.aborted) return null;

      const byRank = new Map<number, EngineLine>();
      const halt = () => {
        this.send('stop');
        this.watch(STOP_GRACE, () => this.fail(new EngineError('timeout')));
      };
      let stopped = false;
      const onAbort = () => {
        stopped = true;
        halt();
      };
      const collect: Listener = (line) => {
        if (!stopped) this.watch(SEARCH_SILENCE + (options.movetime ?? 0), halt);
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

      signal?.addEventListener('abort', onAbort);
      this.listeners.add(collect);
      this.searching = true;
      this.watch(SEARCH_SILENCE + (options.movetime ?? 0), halt);
      try {
        this.send(`setoption name MultiPV value ${options.multipv ?? 1}`);
        this.send(`position fen ${fen}`);
        const limits = [
          options.depth ? `depth ${options.depth}` : '',
          options.movetime ? `movetime ${options.movetime}` : '',
        ].filter(Boolean);
        this.send(`go ${limits.length ? limits.join(' ') : 'depth 12'}`);
        const answer = await this.waitFor((line) => line.startsWith('bestmove')).catch((error) => {
          if (signal?.aborted) return ''; // quem cancelou não quer saber do motor
          throw error;
        });
        if (signal?.aborted) return null;
        const bestmove = answer.split(' ')[1] ?? '';
        return { bestmove, lines: sorted() };
      } finally {
        clearTimeout(this.timer);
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
    this.fail(new EngineError('crash'));
  }
}

export type EngineRole = 'play' | 'analysis';

const shared = new Map<EngineRole, Engine>();

/**
 * Motores do app, criados na primeira vez que alguém precisa deles, e de novo se o anterior falhou.
 * São dois para a análise de uma partida não travar o bot de quem está jogando:
 * "play" (bots, lições, treinos) e "analysis" (revisão de partidas e tabuleiro de análise).
 */
export function getEngine(role: EngineRole = 'play'): Engine {
  let engine = shared.get(role);
  if (!engine || engine.dead) {
    const url = new URL('engine/stockfish-19-lite-single.js', document.baseURI).href;
    engine = new Engine(url);
    shared.set(role, engine);
  }
  return engine;
}

/** O botão "Tentar de novo": joga fora o motor que falhou e espera o novo ficar pronto. Um motor bom fica como está. */
export const retryEngine = (role: EngineRole = 'play'): Promise<void> => getEngine(role).ready;
