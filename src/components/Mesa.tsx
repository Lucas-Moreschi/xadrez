import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import type { Side } from '../chess/clock';
import { leaveTable, sceneKey } from './camera';
import { calm } from './motion';
import { Piece, type PieceName } from './Piece';

const NAMES: Record<string, PieceName> = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };

interface Standing {
  square: number;
  x: number;
  y: number;
  name: PieceName;
  side: Side;
}

function piecesOf(fen: string, orientation: Side): Standing[] {
  const list: Standing[] = [];
  fen
    .split(' ')[0]
    .split('/')
    .forEach((row, rank) => {
      let file = 0;
      for (const char of row) {
        if (/\d/.test(char)) {
          file += Number(char);
          continue;
        }
        const [x, y] = orientation === 'w' ? [file, rank] : [7 - file, 7 - rank];
        list.push({ square: rank * 8 + file, x, y, name: NAMES[char.toLowerCase()], side: char === char.toUpperCase() ? 'w' : 'b' });
        file++;
      }
    });
  return list;
}

/**
 * O tabuleiro em pé sobre a mesa, visto de lado. Clicar nele faz o mesmo que o botão principal da tela. Na hora de jogar entra o tabuleiro reto,
 * porque em perspectiva as casas do fundo encolhem e fica fácil errar o clique.
 */
export function Mesa({ fen, orientation = 'w', onOpen }: { fen: string; orientation?: Side; onOpen?: () => void }) {
  const element = useRef<HTMLDivElement>(null);
  const pieces = useMemo(() => piecesOf(fen, orientation), [fen, orientation]);
  const key = sceneKey(fen, orientation);

  // Ao sair, deixa a cena guardada: se a próxima tela abrir com um tabuleiro, a câmera desce até ele.
  useLayoutEffect(() => {
    const node = element.current!;
    return () => leaveTable(node, key);
  }, [key]);

  useEffect(() => {
    if (!window.matchMedia('(hover: hover) and (pointer: fine)').matches || calm()) return;
    const onMove = (event: PointerEvent) => {
      const style = element.current?.style;
      style?.setProperty('--mx', `${((0.5 - event.clientX / window.innerWidth) * 12).toFixed(2)}deg`);
      style?.setProperty('--my', `${((0.5 - event.clientY / window.innerHeight) * 7).toFixed(2)}deg`);
    };
    window.addEventListener('pointermove', onMove, { passive: true });
    return () => window.removeEventListener('pointermove', onMove);
  }, []);

  return (
    <div className="mesa__lugar" aria-hidden="true">
      <div ref={element} className={`mesa${onOpen ? ' mesa--abre' : ''}`} onClick={onOpen}>
        <div className="mesa__plano">
          <span className="mesa__sombra" />
          <span className="mesa__borda mesa__borda--frente" />
          <span className="mesa__borda mesa__borda--lado" />
          <span className="mesa__casas" />
          {pieces.map(({ square, x, y, name, side }) => (
            <span key={`${square}${name}${side}`} className="mesa__peca" style={{ left: `${x * 12.5}%`, top: `${y * 12.5}%` }}>
              <Piece name={name} side={side} className="mesa__figura" />
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}
