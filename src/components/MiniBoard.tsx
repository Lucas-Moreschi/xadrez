import { memo } from 'react';
import type { Side } from '../chess/clock';

const NAMES: Record<string, string> = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };

/** Tabuleirinho parado, para cartões. É só enfeite que ajuda a reconhecer: o texto ao lado diz o que é. */
export const MiniBoard = memo(function MiniBoard({ fen, orientation = 'w' }: { fen: string; orientation?: Side }) {
  let html = '';
  fen
    .split(' ')[0]
    .split('/')
    .forEach((row, y) => {
      let x = 0;
      for (const char of row) {
        const kind = NAMES[char.toLowerCase()];
        if (!kind) {
          x += Number(char) || 0;
          continue;
        }
        const [left, top] = orientation === 'w' ? [x, y] : [7 - x, 7 - y];
        html += `<piece class="${kind} ${char === char.toLowerCase() ? 'black' : 'white'}" style="left:${left * 12.5}%;top:${top * 12.5}%"></piece>`;
        x += 1;
      }
    });
  return <span className="mini cg-wrap" aria-hidden="true" dangerouslySetInnerHTML={{ __html: html }} />;
});
