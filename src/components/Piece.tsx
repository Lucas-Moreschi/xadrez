import { createElement } from 'react';
import type { AVATAR_PIECES } from '../storage/profile';

export type PieceName = (typeof AVATAR_PIECES)[number];

/** O elemento que o chessground estiliza com a imagem da peça. Criado pelo React: o nome da peça nunca vira HTML. */
export const pieceTag = (name: PieceName, side: 'w' | 'b' = 'w') => createElement('piece', { className: `${name} ${side === 'w' ? 'white' : 'black'}` });

/** Desenho de uma peça, o mesmo do tabuleiro. Só enfeite: o texto ao lado diz o que é. */
export function Piece({ name, side = 'w', className = 'piece' }: { name: PieceName; side?: 'w' | 'b'; className?: string }) {
  return (
    <span className={`${className} cg-wrap`} aria-hidden="true">
      {pieceTag(name, side)}
    </span>
  );
}
