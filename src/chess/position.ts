import { Chess, validateFen, type Square } from 'chess.js';
import { other, outcomeOf } from './game';

/**
 * O que impede de usar uma posição colada pela pessoa:
 * "invalid" (o texto não é um FEN), "check" (o rei de quem não joga já está em xeque, o que as regras não permitem),
 * "pieces" (peças demais) ou "over" (a partida já terminou nela: serve para analisar, não para jogar).
 */
export type PositionProblem = 'invalid' | 'check' | 'pieces' | 'over';

/** Confere uma posição. Null quando dá para jogar a partir dela. */
export function positionProblem(fen: string): PositionProblem | null {
  const text = fen.trim();
  if (!validateFen(text).ok) return 'invalid';
  let chess: Chess;
  try {
    chess = new Chess(text);
  } catch {
    return 'invalid';
  }
  const pieces = chess.board().flat();
  for (const side of ['w', 'b'] as const) {
    const own = pieces.filter((piece) => piece?.color === side);
    if (own.length > 16 || own.filter((piece) => piece!.type === 'p').length > 8) return 'pieces';
  }
  const waiting = other(chess.turn());
  const king = pieces.find((piece) => piece?.type === 'k' && piece.color === waiting);
  if (!king) return 'invalid';
  if (chess.isAttacked(king.square as Square, chess.turn())) return 'check';
  return outcomeOf(chess) ? 'over' : null;
}

/** A posição pode ir para o tabuleiro de análise? Partida terminada pode; posição impossível não. */
export const canAnalyze = (fen: string): boolean => [null, 'over'].includes(positionProblem(fen));

/** Quantos meios-lances já tinham passado numa posição, pelo número do lance e pela vez que o FEN traz. */
export function pliesBefore(fen: string): number {
  const [, turn, , , , full] = fen.split(' ');
  return (Math.max(1, Number(full) || 1) - 1) * 2 + (turn === 'b' ? 1 : 0);
}

/** O número que aparece na planilha para o lance `ply` (1 = o primeiro da partida), também em partida que não começou do início. */
export function moveNumberOf(startFen: string, ply: number): { number: number; side: 'w' | 'b' } {
  const at = pliesBefore(startFen) + ply;
  return { number: Math.ceil(at / 2), side: at % 2 === 1 ? 'w' : 'b' };
}
