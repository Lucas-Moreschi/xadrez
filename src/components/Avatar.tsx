import type { Avatar as AvatarChoice } from '../storage/profile';

/** Retrato do jogador: uma peça branca sobre uma cor, à escolha dele. */
export function Avatar({ avatar, size = 40 }: { avatar: AvatarChoice; size?: number }) {
  return (
    <span
      className="avatar cg-wrap"
      data-color={avatar.color}
      style={{ width: size, height: size }}
      aria-hidden="true"
      // <piece> é o elemento que o chessground estiliza com a imagem da peça; o React não conhece essa tag
      dangerouslySetInnerHTML={{ __html: `<piece class="${avatar.piece} white"></piece>` }}
    />
  );
}
