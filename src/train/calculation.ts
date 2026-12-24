import { Chess } from 'chess.js';
import type { Side } from '../chess/clock';
import { uciToMove } from '../chess/game';
import type { Puzzle } from './puzzles';

export interface CalcTask {
  puzzle: Puzzle;
  /** posição mostrada (depois do lance que arma o problema) */
  fen: string;
  side: Side;
  /** lances a imaginar, em SAN, numerados */
  shown: string;
  /** o lance pedido, em UCI e SAN */
  answer: string;
  answerSan: string;
  /** posição real no momento da pergunta */
  finalFen: string;
  /** todas as posições, da mostrada até depois do lance pedido */
  fens: string[];
}

export function toTask(puzzle: Puzzle): CalcTask | null {
  const chess = new Chess(puzzle.fen);
  const play = (uci: string) => chess.move(uciToMove(uci));
  try {
    play(puzzle.moves[0]);
    const fen = chess.fen();
    const side = chess.turn() as Side;
    const line = puzzle.moves.slice(1);
    if (line.length < 3 || line.length % 2 === 0) return null;
    const fens = [fen];
    const parts: string[] = [];
    let number = Number(fen.split(' ')[5]);
    for (const uci of line.slice(0, -1)) {
      const white = chess.turn() === 'w';
      const move = play(uci);
      fens.push(chess.fen());
      parts.push(white ? `${number}. ${move.san}` : parts.length === 0 ? `${number}... ${move.san}` : move.san);
      if (!white) number += 1;
    }
    const finalFen = chess.fen();
    const answer = line[line.length - 1];
    const last = play(answer);
    fens.push(chess.fen());
    return { puzzle, fen, side, shown: parts.join(' '), answer, answerSan: last.san, finalFen, fens };
  } catch {
    return null;
  }
}

/** O lance apontado, com a peça da promoção, se ele existir na posição. */
export function pointed(task: Pick<CalcTask, 'finalFen' | 'answer'>, from: string, to: string): { uci: string; right: boolean } | null {
  const moves = new Chess(task.finalFen).moves({ verbose: true }).filter((move) => move.from === from && move.to === to);
  if (moves.length === 0) return null;
  const uci = (move: (typeof moves)[number]) => move.from + move.to + (move.promotion ?? '');
  // A tela só pede as casas: qualquer mate vale, e na promoção vale a peça da resposta.
  const right = moves.find((move) => uci(move) === task.answer || move.san.endsWith('#'));
  return right ? { uci: uci(right), right: true } : { uci: uci(moves.find((move) => move.promotion === 'q') ?? moves[0]), right: false };
}
