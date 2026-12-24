import { Chess } from 'chess.js';
import { replay } from './game';

export function pgnDate(timestamp: number): string {
  const d = new Date(timestamp);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}.${pad(d.getMonth() + 1)}.${pad(d.getDate())}`;
}

/** Tempo no formato que Chess.com e Lichess usam no comentário do lance: "0:02:58.9". */
function clockComment(ms: number): string {
  const tenths = Math.round(ms / 100);
  const pad = (n: number) => String(n).padStart(2, '0');
  const seconds = Math.floor(tenths / 10);
  return `[%clk ${Math.floor(seconds / 3600)}:${pad(Math.floor(seconds / 60) % 60)}:${pad(seconds % 60)}.${tenths % 10}]`;
}

/** Monta o PGN de uma partida a partir dos lances e dos cabeçalhos. `clocks` é o tempo que sobrou depois de cada lance, em ms. */
export function buildPgn(moves: readonly string[], headers: Record<string, string>, clocks?: readonly number[]): string {
  // Com o cabeçalho FEN a partida começa de uma posição montada, e o chess.js grava SetUp e FEN sozinho.
  const timed = clocks !== undefined && clocks.length === moves.length;
  const chess = replay(timed ? [] : moves, headers.FEN);
  if (timed) {
    moves.forEach((san, i) => {
      chess.move(san);
      chess.setComment(clockComment(clocks[i]));
    });
  }
  for (const [key, value] of Object.entries(headers)) if (key !== 'FEN') chess.setHeader(key, value);
  return chess.pgn();
}

/** Um arquivo PGN pode trazer várias partidas, separadas por uma linha em branco antes do próximo cabeçalho. */
export function splitPgn(text: string): string[] {
  return text
    .replace(/\r\n?/g, '\n')
    .split(/\n\s*\n(?=\[)/)
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
}

export interface ParsedMove {
  san: string;
  from: string;
  to: string;
  /** posição depois do lance */
  fen: string;
  /** tempo que restava no relógio depois do lance, em segundos, quando o PGN traz essa informação */
  clock?: number;
}

export interface ParsedGame {
  headers: Record<string, string>;
  startFen: string;
  moves: ParsedMove[];
  /** PGN normalizado, como o chess.js escreve */
  pgn: string;
}

/** O que identifica uma partida: mesmos jogadores, data, resultado e lances. */
export const gameKey = ({ headers, startFen, moves }: ParsedGame): string =>
  JSON.stringify([headers.White, headers.Black, headers.Date, headers.Result, startFen, moves.map((move) => move.san)]);

/** Lê um PGN. Lança erro se o texto não for uma partida válida. */
export function parsePgn(text: string): ParsedGame {
  const chess = new Chess();
  chess.loadPgn(text);
  const history = chess.history({ verbose: true });
  const headers = chess.getHeaders();
  // Sem lances só faz sentido guardar se o PGN trouxer uma posição montada (cabeçalho FEN).
  if (history.length === 0 && !headers.FEN) {
    throw new Error('PGN sem lances');
  }
  // Chess.com e Lichess anotam o relógio num comentário depois de cada lance: {[%clk 0:02:58.9]}
  const clocks = new Map<string, number>();
  for (const { fen, comment } of chess.getComments()) {
    const clk = /%clk (\d+):(\d+):(\d+(?:\.\d+)?)/.exec(comment);
    if (clk) clocks.set(fen, Number(clk[1]) * 3600 + Number(clk[2]) * 60 + Number(clk[3]));
  }
  return {
    headers,
    startFen: history.length > 0 ? history[0].before : chess.fen(),
    moves: history.map((m) => {
      const move: ParsedMove = { san: m.san, from: m.from, to: m.to, fen: m.after };
      const clock = clocks.get(m.after);
      if (clock !== undefined) move.clock = clock;
      return move;
    }),
    pgn: chess.pgn(),
  };
}
