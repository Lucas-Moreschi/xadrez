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
  for (const [key, value] of Object.entries(headers)) if (key !== 'FEN') chess.setHeader(key, value.replaceAll('"', "'")); // aspas fechariam o cabeçalho antes da hora
  return chess.pgn();
}

/** Lance em UCI, como o motor escreve. */
export const uciOf = ({ from, to, promotion }: Pick<ParsedMove, 'from' | 'to' | 'promotion'>): string => from + to + (promotion ?? '');

/** Um arquivo PGN pode trazer várias partidas: outra começa num cabeçalho depois de lances, ou no lance 1 depois de um resultado. */
export function splitPgn(text: string): string[] {
  const parts: string[] = [];
  let part: string[] = [];
  let last = ''; // última linha de lances da partida atual
  for (const line of text.split(/\r\n?|\n/)) {
    const header = /^\s*\[\w+\s+"/.test(line);
    const restart = /^\s*1\s*\.(?!\.)/.test(line) && /(?:1-0|0-1|1\/2-1\/2|\*)\s*$/.test(last);
    if ((header && last) || restart) {
      parts.push(part.join('\n'));
      part = [];
      last = '';
    }
    part.push(line);
    if (!header && line.trim()) last = line;
  }
  return [...parts, part.join('\n')].map((one) => one.trim()).filter((one) => one.length > 0);
}

export interface ParsedMove {
  san: string;
  from: string;
  to: string;
  /** a peça escolhida, quando um peão chega ao fim */
  promotion?: string;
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
  chess.loadPgn(text.replace(/\}\s*\{/g, ' ')); // o chess.js só aceita um comentário por lance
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
      if (m.promotion) move.promotion = m.promotion;
      const clock = clocks.get(m.after);
      if (clock !== undefined) move.clock = clock;
      return move;
    }),
    pgn: chess.pgn(),
  };
}
