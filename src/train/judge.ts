import { Chess } from 'chess.js';
import { candidateWin } from '../bots/brain';
import { getEngine } from '../engine/uci';

/** Chance de vitória (0 a 100) de quem está na vez, segundo o motor. */
export async function winOf(fen: string, signal?: AbortSignal, depth = 12): Promise<number | null> {
  const result = await getEngine('play').search(fen, { depth, multipv: 1 }, signal);
  const line = result?.lines[0];
  return line ? candidateWin(line) : null;
}

export const winOfLine = candidateWin;

/** "Converter" dá certo se, no fim, a pessoa ganharia quase sempre daqui; "jogar o plano", se não ficou pior. */
export const CONVERTED = 85;
export const HELD = 40;

/** Um lance que custou caro: caiu muito a chance de vitória, e a posição já não está ganha de qualquer jeito. */
export const isCostly = (before: number, after: number): boolean => before - after >= 12 && after < CONVERTED;

/** Quanto um lance perde, em pontos de chance de vitória, em relação ao melhor da posição. Null se o motor não respondeu. */
export async function lossOf(fen: string, san: string, signal?: AbortSignal): Promise<number | null> {
  const after = new Chess(fen);
  after.move(san);
  if (after.isCheckmate()) return 0;
  const [best, theirs] = await Promise.all([winOf(fen, signal), after.isGameOver() ? Promise.resolve(50) : winOf(after.fen(), signal)]);
  if (best === null || theirs === null) return null;
  return Math.max(0, best - (100 - theirs));
}
