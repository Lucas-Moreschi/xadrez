import type { Avatar as AvatarChoice } from '../storage/profile';
import { pieceTag } from './Piece';

/** Retrato do jogador: uma peça branca sobre uma cor, à escolha dele. */
export function Avatar({ avatar, size = 40 }: { avatar: AvatarChoice; size?: number }) {
  return (
    <span className="avatar cg-wrap" data-color={avatar.color} style={{ width: size, height: size }} aria-hidden="true">
      {pieceTag(avatar.piece)}
    </span>
  );
}
