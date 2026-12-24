import type { AVATAR_PIECES } from '../storage/profile';

export type PieceName = (typeof AVATAR_PIECES)[number];

/** Desenho de uma peça, o mesmo do tabuleiro. Só enfeite: o texto ao lado diz o que é. */
export function Piece({ name, side = 'w', className = 'piece' }: { name: PieceName; side?: 'w' | 'b'; className?: string }) {
  return <span className={`${className} cg-wrap`} aria-hidden="true" dangerouslySetInnerHTML={{ __html: `<piece class="${name} ${side === 'w' ? 'white' : 'black'}"></piece>` }} />;
}
