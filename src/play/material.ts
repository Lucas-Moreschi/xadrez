import type { Chess, PieceSymbol, Square } from 'chess.js';
import type { Side } from '../chess/clock';
import { other } from '../chess/game';

const VALUE: Record<PieceSymbol, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 100 };

export interface Material {
  /** peças que cada lado capturou, da mais valiosa para a menos */
  taken: Record<Side, PieceSymbol[]>;
  /** vantagem das brancas em pontos (negativa: das pretas) */
  diff: number;
}

/** O que já foi capturado e quem está com mais material. Conta pelos lances: serve também para posição montada. */
export function materialOf(chess: Chess): Material {
  const taken: Material['taken'] = { w: [], b: [] };
  for (const move of chess.history({ verbose: true })) if (move.captured) taken[move.color].push(move.captured);
  for (const list of [taken.w, taken.b]) list.sort((a, b) => VALUE[b] - VALUE[a]);
  let diff = 0;
  for (const piece of chess.board().flat()) if (piece && piece.type !== 'k') diff += piece.color === 'w' ? VALUE[piece.type] : -VALUE[piece.type];
  return { taken, diff };
}

/** A peça mais valiosa deste lado que o adversário pode capturar de graça ou com lucro. */
export function hangingPiece(chess: Chess, side: Side): { square: Square; type: PieceSymbol } | null {
  let worst: { square: Square; type: PieceSymbol } | null = null;
  for (const piece of chess.board().flat()) {
    if (!piece || piece.color !== side || piece.type === 'k') continue;
    const attackers = chess.attackers(piece.square, other(side));
    if (attackers.length === 0) continue;
    const defended = chess.attackers(piece.square, side).length > 0;
    const cheapest = Math.min(...attackers.map((square) => VALUE[chess.get(square)!.type]));
    if (defended && cheapest >= VALUE[piece.type]) continue;
    if (!worst || VALUE[piece.type] > VALUE[worst.type]) worst = { square: piece.square, type: piece.type };
  }
  return worst;
}
