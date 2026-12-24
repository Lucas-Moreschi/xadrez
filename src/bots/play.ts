import type { Chess, Move } from 'chess.js';
import { getEngine } from '../engine/uci';
import { chesscomToLichess, decide, paramsFor, phaseOfFen, skillFor, type BotParams, type FitRow, type Phase } from './brain';
import fit from './fit.json';
import type { Bot, Style } from './ladder';
import scale from './scale.json';

const TABLE = fit.rows as FitRow[];

/** Os parâmetros de jogo de um bot: o rating dele vai para a escala do Lichess e, de lá, para o ajuste que vale aquilo no torneio. */
export const paramsOf = (bot: Bot): BotParams => paramsFor(skillFor(chesscomToLichess(bot.rating), scale.scale), TABLE);

// ---------- livro de aberturas ----------

type Book = Record<string, Record<string, number>>;
const BOOK_BANDS = [600, 800, 1000, 1200, 1400, 1600, 1800, 2000, 2200, 2400];
const books = new Map<number, Promise<Book>>();

function loadBook(bot: Bot): Promise<Book> {
  const lichess = chesscomToLichess(bot.rating);
  const band = BOOK_BANDS.reduce((best, value) => (Math.abs(value + 100 - lichess) < Math.abs(best + 100 - lichess) ? value : best));
  let promise = books.get(band);
  if (!promise) {
    promise = fetch(new URL(`bots/book-${band}.json`, document.baseURI))
      .then((response) => (response.ok ? (response.json() as Promise<Book>) : {}))
      .catch(() => ({}));
    books.set(band, promise);
  }
  return promise;
}

/** Nos primeiros lances o bot joga o que humanos do nível dele jogam de verdade, na mesma proporção. */
async function bookMove(bot: Bot, chess: Chess, history: readonly string[], random: () => number): Promise<string | null> {
  if (history.length > 12) return null;
  const options = (await loadBook(bot))[history.join(' ')];
  if (!options) return null;
  const legal = new Set(chess.moves());
  const entries = Object.entries(options).filter(([san]) => legal.has(san));
  const total = entries.reduce((sum, [, n]) => sum + n, 0);
  if (total < 5) return null;
  let roll = random() * total;
  for (const [san, n] of entries) {
    roll -= n;
    if (roll < 0) return san;
  }
  return null;
}

// ---------- personalidade ----------

const distance = (a: string, b: string) => Math.max(Math.abs(a.charCodeAt(0) - b.charCodeAt(0)), Math.abs(Number(a[1]) - Number(b[1])));

/** O gosto pessoal de cada estilo, em pontos de chance de vitória somados ao que o bot acha do lance. */
function styleBias(style: Style, chess: Chess): ((uci: string) => number) | undefined {
  if (style === 'balanced') return undefined;
  const moves = new Map<string, Move>();
  for (const move of chess.moves({ verbose: true })) moves.set(move.from + move.to + (move.promotion ?? ''), move);
  const enemy = chess.turn() === 'w' ? 'b' : 'w';
  let enemyKing = 'e8';
  for (const row of chess.board()) for (const piece of row) if (piece && piece.type === 'k' && piece.color === enemy) enemyKing = piece.square;

  return (uci) => {
    const move = moves.get(uci);
    if (!move) return 0;
    const check = /[+#]/.test(move.san);
    const capture = move.isCapture() || move.isEnPassant();
    const castle = move.isKingsideCastle() || move.isQueensideCastle();
    switch (style) {
      case 'attacker': {
        const closer = distance(move.from, enemyKing) - distance(move.to, enemyKing);
        return (check ? 2 : 0) + (capture ? 0.8 : 0) + (move.piece !== 'k' ? closer * 0.35 : 0);
      }
      case 'trader':
        return capture ? 2 : 0;
      case 'solid': {
        const closer = distance(move.from, enemyKing) - distance(move.to, enemyKing);
        return (castle ? 2.5 : 0) + (move.piece === 'k' || move.piece === 'p' ? 0 : -closer * 0.2);
      }
    }
  };
}

// ---------- tempo de reflexão ----------

export interface BotClock {
  /** milissegundos no relógio do bot */
  remaining: number;
  increment: number;
}

/** Fração do tempo restante que um humano gasta por lance no blitz, por fase (medido nas mesmas partidas). */
const TIME_SHARE: Record<Phase, number> = { open: 0.018, mid: 0.065, end: 0.075 };

/** Quanto o bot "pensa" antes de jogar: como gente, mais no meio-jogo, quase nada no lance forçado ou no apuro. */
export function thinkTime(phase: Phase, clock: BotClock | null, obvious: boolean, random: () => number): number {
  if (!clock) return obvious ? 400 : 500 + random() * 900;
  if (clock.remaining < 10_000) return 150 + random() * 350;
  // Variação grande de um lance para outro: a maioria rápida, alguns longos.
  const jitter = Math.exp((random() + random() + random() - 1.5) * 0.9);
  const planned = clock.remaining * TIME_SHARE[phase] * jitter + clock.increment * 0.6;
  const capped = Math.min(planned, clock.remaining * 0.2, 25_000);
  return Math.max(350, obvious ? capped * 0.25 : capped);
}

// ---------- o lance ----------

export interface BotMoveRequest {
  bot: Bot;
  chess: Chess;
  /** lances da partida em SAN; o livro só vale para partidas que começaram da posição inicial */
  history: readonly string[];
  fromStart: boolean;
  clock: BotClock | null;
  signal: AbortSignal;
  random?: () => number;
}

export interface BotMove {
  uci: string;
  /** quanto tempo o bot deve levar ao todo, em ms */
  think: number;
}

export async function chooseBotMove({ bot, chess, history, fromStart, clock, signal, random = Math.random }: BotMoveRequest): Promise<BotMove | null> {
  const fen = chess.fen();
  const phase = phaseOfFen(fen);
  const legal = chess.moves({ verbose: true });
  if (legal.length === 0) return null;
  if (legal.length === 1) {
    const only = legal[0];
    return { uci: only.from + only.to + (only.promotion ?? ''), think: thinkTime(phase, clock, true, random) };
  }

  if (bot.max) {
    const movetime = clock ? Math.max(200, Math.min(1500, clock.remaining / 40 + clock.increment * 0.7)) : 1500;
    const result = await getEngine('play').search(fen, { movetime, multipv: 1 }, signal);
    return result ? { uci: result.bestmove, think: 0 } : null;
  }

  if (fromStart) {
    const san = await bookMove(bot, chess, history, random);
    const move = san ? legal.find((item) => item.san === san) : undefined;
    if (move) return { uci: move.from + move.to + (move.promotion ?? ''), think: thinkTime('open', clock, history.length < 6, random) };
  }

  const past = chess.history({ verbose: true });
  const choice = await decide(
    {
      fen,
      rating: bot.rating,
      params: paramsOf(bot),
      legal: legal.map((move) => ({ uci: move.from + move.to + (move.promotion ?? ''), after: move.after })),
      history: [past[0]?.before ?? fen, ...past.map((move) => move.after)],
      random,
      bias: styleBias(bot.style, chess),
      rushed: clock !== null && clock.remaining < 10_000,
    },
    async (depth, multipv) => (await getEngine('play').search(fen, { depth, multipv }, signal))?.lines ?? null,
  );
  if (!choice) return null;
  const { uci } = choice;

  // Lance "óbvio" (recaptura ou única boa opção) sai rápido.
  const [first, second] = choice.lines;
  const gap = second ? Math.abs((first.cp ?? 0) - (second.cp ?? 0)) : 1000;
  const last = past.at(-1);
  const recapture = last?.isCapture() === true && uci.slice(2, 4) === last.to;
  return { uci, think: thinkTime(phase, clock, recapture || (uci === first.move && gap > 250), random) };
}
