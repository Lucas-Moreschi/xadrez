import { Chess, type Move, type PieceSymbol, type Square } from 'chess.js';
import type { Side } from '../chess/clock';
import { bestGain, captures, PIECE_VALUE, threatsTo } from '../chess/exchange';
import type { MoveInput } from '../chess/game';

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
  for (const list of [taken.w, taken.b]) list.sort((a, b) => PIECE_VALUE[b] - PIECE_VALUE[a]);
  let diff = 0;
  for (const piece of chess.board().flat()) if (piece) diff += piece.color === 'w' ? PIECE_VALUE[piece.type] : -PIECE_VALUE[piece.type];
  return { taken, diff };
}

/** A peça mais valiosa deste lado que o adversário pode capturar com lucro, por lances legais e contando as retomadas. */
export function hangingPiece(chess: Chess, side: Side): { square: Square; type: PieceSymbol } | null {
  let worst: { square: Square; type: PieceSymbol } | null = null;
  for (const [square, { type }] of threatsTo(chess, side)) if (!worst || PIECE_VALUE[type] > PIECE_VALUE[worst.type]) worst = { square, type };
  return worst;
}

/** O que um lance deixa o adversário ganhar. */
export interface GiveAway {
  /** a peça que se perde, na casa em que ela fica depois do lance */
  type: PieceSymbol;
  square: Square;
  /** quem a captura, e de onde */
  by: PieceSymbol;
  from: Square;
}

/** Abaixo disto não vale interromper: um peão pode ser entregue de propósito. */
const WORTH_WARNING = 2;

const matesNow = (chess: Chess) => chess.moves().some((san) => san.endsWith('#'));

/** O saldo que o adversário consegue depois do lance, descontado o que o lance capturou e o que se toma de volta. */
function balanceAfter(chess: Chess, move: Move): { lost: number; what: GiveAway | null } {
  chess.move(move);
  const gained = (move.captured ? PIECE_VALUE[move.captured] : 0) + (move.promotion ? PIECE_VALUE[move.promotion] - 1 : 0);
  let lost = 0;
  let what: GiveAway | null = null;
  for (const taking of captures(chess)) {
    const value = PIECE_VALUE[taking.captured!] - gained;
    if (value < WORTH_WARNING || value <= lost) continue;
    chess.move(taking);
    const net = value - bestGain(chess);
    if (net >= WORTH_WARNING && net > lost && !matesNow(chess)) {
      lost = net;
      what = { type: taking.captured!, square: taking.to, by: taking.piece, from: taking.from };
    }
    chess.undo();
  }
  chess.undo();
  return { lost, what };
}

/**
 * Antes de confirmar um lance: ele entrega material? Devolve o que se perde, ou null se está tudo bem.
 * Não avisa quando a perda já era inevitável, porque aí não há lance melhor a procurar.
 */
export function givesAway(chess: Chess, input: MoveInput): GiveAway | null {
  const board = new Chess(chess.fen());
  const moves = board.moves({ verbose: true });
  const move = moves.find((item) => item.from === input.from && item.to === input.to && (item.promotion ?? 'q') === (input.promotion ?? 'q'));
  if (!move || move.san.endsWith('#')) return null;
  const { lost, what } = balanceAfter(board, move);
  if (!what) return null;
  const avoidable = moves.some((item) => item !== move && balanceAfter(board, item).lost <= lost - WORTH_WARNING);
  return avoidable ? what : null;
}

/** O lance deixa o adversário dar mate já na resposta? Também serve de aviso antes de confirmar. */
export function allowsMate(chess: Chess, input: MoveInput): boolean {
  const board = new Chess(chess.fen());
  try {
    board.move(input);
  } catch {
    return false;
  }
  return matesNow(board);
}
