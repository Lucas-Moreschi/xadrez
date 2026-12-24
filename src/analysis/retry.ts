import { Chess } from 'chess.js';
import { candidateWin } from '../bots/brain';
import { getEngine } from '../engine/uci';

/** Quanto um lance pode perder, em pontos de chance de vitória, e ainda contar como bom. */
export const TOLERANCE = 4;
const DEPTH = 12;

/** Chance de vitória de quem está na vez. */
export async function winAfter(fen: string, signal?: AbortSignal): Promise<number | null> {
  const result = await getEngine('play').search(fen, { depth: DEPTH, multipv: 1 }, signal);
  const line = result?.lines[0];
  return line ? candidateWin(line) : null;
}

/** O lance tentado no lugar do erro: é o melhor, é bom também, ou ainda perde? */
export async function judgeRetry(fen: string, uci: string, best: string | undefined, signal: AbortSignal): Promise<'best' | 'good' | 'worse'> {
  if (uci === best) return 'best';
  const after = new Chess(fen);
  after.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
  if (after.isCheckmate()) return 'best';
  const [top, theirs] = [await winAfter(fen, signal), await winAfter(after.fen(), signal)];
  return top !== null && theirs !== null && top - (100 - theirs) <= TOLERANCE ? 'good' : 'worse';
}
