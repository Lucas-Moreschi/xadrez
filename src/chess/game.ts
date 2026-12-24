import { Chess, type Square } from 'chess.js';
import type { Side } from './clock';

export type Result = '1-0' | '0-1' | '1/2-1/2';

export type EndReason =
  | 'checkmate'
  | 'stalemate'
  | 'insufficient'
  | 'threefold'
  | 'fifty'
  | 'time'
  | 'timeInsufficient'
  | 'resign'
  | 'agreement';

export interface Outcome {
  result: Result;
  reason: EndReason;
  winner: Side | null;
}

export interface MoveInput {
  from: string;
  to: string;
  promotion?: string;
}

export const other = (side: Side): Side => (side === 'w' ? 'b' : 'w');

export function win(winner: Side, reason: EndReason): Outcome {
  return { result: winner === 'w' ? '1-0' : '0-1', reason, winner };
}

export function draw(reason: EndReason): Outcome {
  return { result: '1/2-1/2', reason, winner: null };
}

/** Reconstrói a posição jogando a lista de lances (em SAN) desde o início, ou desde `startFen`. */
export function replay(moves: readonly string[], startFen?: string): Chess {
  const chess = startFen ? new Chess(startFen) : new Chess();
  for (const san of moves) chess.move(san);
  return chess;
}

/** Casas de destino legais de cada peça, no formato que o tabuleiro espera. */
export function destsOf(chess: Chess): Map<string, string[]> {
  const dests = new Map<string, string[]>();
  for (const m of chess.moves({ verbose: true })) {
    const list = dests.get(m.from);
    if (list) list.push(m.to);
    else dests.set(m.from, [m.to]);
  }
  return dests;
}

export function isPromotion(chess: Chess, from: string, to: string): boolean {
  const piece = chess.get(from as Square);
  if (!piece || piece.type !== 'p') return false;
  return to[1] === (piece.color === 'w' ? '8' : '1');
}

/** Resultado decidido pela posição no tabuleiro, ou null se a partida continua. */
export function outcomeOf(chess: Chess): Outcome | null {
  if (chess.isCheckmate()) return win(other(chess.turn()), 'checkmate');
  if (chess.isStalemate()) return draw('stalemate');
  if (chess.isInsufficientMaterial()) return draw('insufficient');
  if (chess.isThreefoldRepetition()) return draw('threefold');
  if (chess.isDrawByFiftyMoves()) return draw('fifty');
  return null;
}

/**
 * O lado ainda consegue dar mate? Rei sozinho ou rei com uma única peça menor não consegue,
 * e nesse caso a queda de seta do adversário vale empate.
 */
export function canMate(chess: Chess, side: Side): boolean {
  const pieces = chess
    .board()
    .flat()
    .filter((p) => p !== null && p.color === side && p.type !== 'k');
  if (pieces.length === 0) return false;
  if (pieces.length === 1) return pieces[0]!.type !== 'b' && pieces[0]!.type !== 'n';
  return true;
}

export function outcomeOnTime(chess: Chess, flagged: Side): Outcome {
  const winner = other(flagged);
  return canMate(chess, winner) ? win(winner, 'time') : draw('timeInsufficient');
}

/** "e2e4", "e7e8q" (formato UCI, o que o motor devolve) para um lance do chess.js. */
export function uciToMove(uci: string): MoveInput {
  const move: MoveInput = { from: uci.slice(0, 2), to: uci.slice(2, 4) };
  if (uci.length > 4) move.promotion = uci[4];
  return move;
}
