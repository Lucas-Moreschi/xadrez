import type { Chess } from 'chess.js';
import type { Side } from '../chess/clock';
import { other } from '../chess/game';
import type { GameConfig } from './botGame';
import { hangingPiece, materialOf } from './material';

/** A primeira partida: de brancas contra o bot mais fraco, com ajuda, sem relógio e sem rating. */
export const GUIDED_GAME: GameConfig = { color: 'w', level: 3, timeControl: 'none', bot: 'b250', opponent: 'bot', assisted: true, guided: true };

export type TipId = 'move' | 'look' | 'develop' | 'castle' | 'check' | 'free' | 'mate' | 'trade' | 'finish';

export interface Tip {
  id: TipId;
  /** seta ou casa que ajuda a entender */
  at?: string;
}

/** Cavalos e bispos que ainda não saíram da primeira fileira. */
const asleep = (chess: Chess, side: Side) =>
  (side === 'w' ? ['b1', 'c1', 'f1', 'g1'] : ['b8', 'c8', 'f8', 'g8']).filter((square) => {
    const piece = chess.get(square as 'b1');
    return piece?.color === side && (piece.type === 'n' || piece.type === 'b');
  }).length;

/**
 * A orientação que cabe nesta posição, na vez da pessoa. Uma por vez, a mais urgente primeiro; as que ela já fechou não voltam.
 */
export function tipFor(chess: Chess, side: Side, closed: readonly string[] = []): Tip | null {
  if (closed.includes('all') || chess.turn() !== side || chess.isGameOver()) return null;
  const ply = chess.history().length;
  const moves = chess.moves();
  const diff = materialOf(chess).diff * (side === 'w' ? 1 : -1);
  const castle = moves.includes('O-O') ? 'O-O' : null;
  const home = side === 'w' ? '1' : '8';
  const tips: Array<Tip | false | null> = [
    chess.inCheck() && { id: 'check' },
    moves.some((san) => san.endsWith('#')) && { id: 'mate' },
    ply < 2 && { id: 'move', at: side === 'w' ? 'e2e4' : 'e7e5' },
    Boolean(hangingPiece(chess, other(side))) && { id: 'free' },
    ply < 4 && { id: 'look' },
    castle && { id: 'castle', at: `e${home}g${home}` },
    ply < 20 && asleep(chess, side) >= 2 && { id: 'develop' },
    diff >= 9 && ply >= 30 && { id: 'finish' },
    diff >= 3 && ply >= 12 && { id: 'trade' },
  ];
  return tips.find((tip): tip is Tip => Boolean(tip) && !closed.includes((tip as Tip).id)) ?? null;
}
