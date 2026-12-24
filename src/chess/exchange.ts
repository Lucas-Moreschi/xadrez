import { Chess, type Color, type Move, type PieceSymbol, type Square } from 'chess.js';

export const PIECE_VALUE: Record<string, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };

/** Quanto vale cada peça numa conta de trocas. */
export type Worth = (piece: string) => number;
export const fullWorth: Worth = (piece) => PIECE_VALUE[piece];

/** Quem retoma primeiro: a peça que vale menos, e o rei por último. */
const order = (piece: string) => (piece === 'k' ? 100 : PIECE_VALUE[piece]);

/** As capturas legais. Rei não se captura: só aparece em posição com a vez trocada. */
export const captures = (chess: Chess): Move[] => chess.moves({ verbose: true }).filter((move) => move.captured && move.captured !== 'k');

/** Quanto se ganha com esta captura, contando as retomadas legais dos dois lados na mesma casa. */
export function gainOf(chess: Chess, move: Move, worth: Worth = fullWorth): number {
  chess.move(move);
  const reply = captures(chess)
    .filter((item) => item.to === move.to)
    .sort((a, b) => order(a.piece) - order(b.piece))[0];
  const back = reply ? Math.max(0, gainOf(chess, reply, worth)) : 0;
  chess.undo();
  return worth(move.captured!) + (move.promotion ? worth(move.promotion) - worth('p') : 0) - back;
}

/** O melhor ganho por captura nesta posição, ou 0 se nenhuma compensa. */
export function bestGain(chess: Chess, worth: Worth = fullWorth): number {
  let best = 0;
  // Sem promoção, ninguém ganha mais do que vale a peça tomada: as de menor valor nem são olhadas.
  for (const move of captures(chess)) if (move.promotion || worth(move.captured!) > best) best = Math.max(best, gainOf(chess, move, worth));
  return best;
}

/** A mesma posição com a vez do outro lado, para ver o que ele ameaça. Null se as regras não deixam montar. */
export function passTurn(chess: Chess): Chess | null {
  const [board, turn, castling, , half, full] = chess.fen().split(' ');
  try {
    return new Chess([board, turn === 'w' ? 'b' : 'w', castling, '-', half, full].join(' '));
  } catch {
    return null;
  }
}

/** O que cada peça de um lado perde se o adversário jogar agora: casa -> pontos, só as que dão lucro a ele. */
export function threatsTo(chess: Chess, side: Color): Map<Square, { type: PieceSymbol; loss: number }> {
  const out = new Map<Square, { type: PieceSymbol; loss: number }>();
  const board = chess.turn() === side ? passTurn(chess) : chess;
  if (!board) return out;
  for (const move of captures(board)) {
    const loss = gainOf(board, move);
    if (loss > (out.get(move.to)?.loss ?? 0)) out.set(move.to, { type: move.captured!, loss });
  }
  return out;
}
