// O Stockfish (o mesmo do app) rodando no Node, para as ferramentas: conferir lições, calibrar bots.
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

export const MATE_CP = 10000;
/** Chance de vitória (0 a 100) a partir da avaliação em centipeões; mesma fórmula do app. */
export const winPercent = (cp) => 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * Math.max(-MATE_CP, Math.min(MATE_CP, cp)))) - 1);
/** Valor único de uma linha: mate vale quase tudo, e mate mais rápido vale mais. */
export const lineCp = (line) => (line.mate !== undefined ? Math.sign(line.mate || 1) * (MATE_CP - Math.abs(line.mate) * 10) : line.cp);

export async function startEngine() {
  const original = console.log;
  let lines = [];
  let waiting = null;
  const engine = require('stockfish')('lite-single', (message) => {
    for (const line of String(message).split('\n')) {
      lines.push(line);
      if (waiting && waiting.test(line)) {
        const done = waiting.resolve;
        waiting = null;
        done(lines);
      }
    }
  });
  console.log = original;
  const send = (command) => engine.processCommand(command);
  const until = (test) =>
    new Promise((resolve) => {
      lines = [];
      waiting = { test: (line) => test.test(line), resolve };
    });

  let ready = until(/^uciok/);
  send('uci');
  await ready;
  send('setoption name Hash value 64');
  ready = until(/^readyok/);
  send('isready');
  await ready;

  let multipvNow = 1;
  /**
   * Analisa uma posição. Devolve as linhas da última profundidade completa, da melhor para a pior,
   * com a avaliação do ponto de vista de quem joga: { move, cp?, mate?, pv, depth }.
   */
  async function analyse(fen, { depth = 12, multipv = 1, searchmoves, movetime } = {}) {
    if (multipv !== multipvNow) {
      send(`setoption name MultiPV value ${multipv}`);
      multipvNow = multipv;
    }
    send(`position fen ${fen}`);
    const done = until(/^bestmove/);
    send(`go ${movetime ? `movetime ${movetime}` : `depth ${depth}`}${searchmoves?.length ? ` searchmoves ${searchmoves.join(' ')}` : ''}`);
    const output = await done;
    const best = new Map();
    // Todas as profundidades, para quem quer comparar a visão rasa com a funda: profundidade -> lance -> linha.
    const byDepth = new Map();
    for (const line of output) {
      if (!line.startsWith('info') || / (upperbound|lowerbound)/.test(line)) continue;
      const pv = / pv (.+)$/.exec(line);
      const score = / score (cp|mate) (-?\d+)/.exec(line);
      const d = / depth (\d+)/.exec(line);
      const index = / multipv (\d+)/.exec(line);
      if (!pv || !score || !d) continue;
      const moves = pv[1].trim().split(' ');
      const entry = { move: moves[0], pv: moves, depth: Number(d[1]) };
      if (score[1] === 'cp') entry.cp = Number(score[2]);
      else entry.mate = Number(score[2]);
      best.set(Number(index?.[1] ?? 1), entry);
      if (!byDepth.has(entry.depth)) byDepth.set(entry.depth, new Map());
      byDepth.get(entry.depth).set(entry.move, entry);
    }
    const top = Math.max(0, ...[...best.values()].map((l) => l.depth));
    const bestmove = /^bestmove (\S+)/.exec(output[output.length - 1])?.[1];
    const result = [...best.entries()].sort((a, b) => a[0] - b[0]).map(([, l]) => l).filter((l) => l.depth === top || multipv === 1);
    return { lines: result, bestmove: bestmove === '(none)' ? null : bestmove, byDepth };
  }

  return {
    analyse,
    send,
    newGame: async () => {
      send('ucinewgame');
      const r = until(/^readyok/);
      send('isready');
      await r;
    },
    quit: () => engine.terminate?.(),
  };
}
