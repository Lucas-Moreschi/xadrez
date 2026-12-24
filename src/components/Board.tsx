import { useEffect, useRef, useState } from 'react';
import { Chessground } from '@lichess-org/chessground';
import type { Api } from '@lichess-org/chessground/api';
import type { DrawShape } from '@lichess-org/chessground/draw';
import type { Key } from '@lichess-org/chessground/types';
import type { Side } from '../chess/clock';

/** Seta ("e2e4") ou círculo ("e4") desenhado por cima do tabuleiro. */
export interface BoardShape {
  /** "e2e4" desenha uma seta; "e4" desenha um círculo */
  at: string;
  brush?: 'green' | 'red' | 'blue' | 'yellow';
}

export interface MoveVerdict {
  at: string;
  ok: boolean;
}

export interface BoardProps {
  fen: string;
  /** lado que aparece embaixo */
  orientation: Side;
  turn: Side;
  /** lado que o usuário pode mover; sem isso o tabuleiro é só para olhar */
  movable?: Side | 'both';
  /** destinos legais por casa de origem; só os lances daqui são aceitos */
  dests?: Map<string, string[]>;
  lastMove?: [string, string];
  /** o rei de quem joga está em xeque */
  check?: boolean;
  coordinates?: boolean;
  /** mude o valor para forçar o tabuleiro a voltar à posição de `fen` */
  syncKey?: number;
  onMove?: (from: string, to: string) => void;
  /** setas e círculos */
  shapes?: readonly BoardShape[];
  /** casas com destaque próprio: nome da casa -> classe CSS */
  marks?: ReadonlyMap<string, string>;
  /** chamado quando o usuário toca numa casa */
  onSelect?: (square: string) => void;
  /** sem regras: qualquer peça vai para qualquer casa (usado nas lições de movimento) */
  free?: boolean;
  /** xadrez às cegas: esconde as peças e tudo que denunciaria onde elas estão */
  blind?: boolean;
  /** resultado do lance, desenhado no canto da casa onde a peça foi solta */
  verdict?: MoveVerdict | null;
  /** ao abrir (ou ao mudar), as peças deste lado brilham uma vez: são as da pessoa */
  intro?: Side;
}

const color = (side: Side) => (side === 'w' ? 'white' : 'black');

function toShape(shape: BoardShape): DrawShape {
  const brush = shape.brush ?? 'green';
  return shape.at.length >= 4
    ? { orig: shape.at.slice(0, 2) as Key, dest: shape.at.slice(2, 4) as Key, brush }
    : { orig: shape.at as Key, brush };
}

const toVerdict = ({ at, ok }: MoveVerdict): DrawShape => ({
  orig: at as Key,
  customSvg: {
    html: `<circle cx="81" cy="19" r="17" fill="${ok ? '#1d7a56' : '#b3301f'}" stroke="#fff" stroke-width="4"/><path d="${ok ? 'M73 19l6 7 11-13' : 'M74 12l14 14M88 12L74 26'}" fill="none" stroke="#fff" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>`,
    center: 'orig',
  },
});

const NO_DESTS = new Map<string, string[]>();

/** O tabuleiro do Lichess (chessground) embrulhado para o React. Ele só desenha; as regras ficam fora. */
export function Board(props: BoardProps) {
  const element = useRef<HTMLDivElement>(null);
  const api = useRef<Api | null>(null);
  const onMove = useRef(props.onMove);
  onMove.current = props.onMove;
  const onSelect = useRef(props.onSelect);
  onSelect.current = props.onSelect;

  useEffect(() => {
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const ground = Chessground(element.current!, {
      animation: { enabled: !reducedMotion, duration: 180 },
      highlight: { lastMove: true, check: true },
      movable: {
        free: false,
        showDests: true,
        events: { after: (from, to) => onMove.current?.(from, to) },
      },
      draggable: { showGhost: true },
      events: { select: (key) => onSelect.current?.(key) },
      drawable: { enabled: true, visible: true },
    });
    api.current = ground;
    return () => {
      ground.destroy();
      api.current = null;
    };
  }, []);

  const { fen, orientation, turn, movable, dests, lastMove, check, coordinates, syncKey, shapes, marks, free, verdict, intro } = props;
  const [presenting, setPresenting] = useState<Side | null>(null);
  useEffect(() => {
    setPresenting(intro ?? null);
    if (!intro) return;
    const timer = window.setTimeout(() => setPresenting(null), 1300);
    return () => window.clearTimeout(timer);
  }, [intro]);

  useEffect(() => {
    const ground = api.current;
    if (!ground) return;
    ground.set({
      fen,
      orientation: color(orientation),
      turnColor: color(turn),
      check: check ?? false,
      lastMove: lastMove as Key[] | undefined,
      coordinates: coordinates ?? true,
      movable: {
        free: free ?? false,
        color: movable === 'both' ? 'both' : movable ? color(movable) : undefined,
        dests: free ? undefined : ((dests ?? NO_DESTS) as Map<Key, Key[]>),
      },
      // Pré-lance: o usuário pode deixar um lance marcado enquanto o adversário pensa.
      premovable: { enabled: movable === 'w' || movable === 'b' },
      highlight: { lastMove: true, check: true, custom: marks ? (new Map(marks) as Map<Key, string>) : undefined },
    });
    ground.setAutoShapes([...(shapes ?? []).map(toShape), ...(verdict ? [toVerdict(verdict)] : [])]);
    if ((movable === 'w' || movable === 'b') && movable === turn) ground.playPremove();
    else if (movable === undefined) ground.cancelPremove();
  }, [fen, orientation, turn, movable, dests, lastMove, check, coordinates, syncKey, shapes, marks, free, verdict]);

  return (
    <div
      className={`board${props.blind ? ' board--blind' : presenting ? ` board--intro-${presenting}` : ''}`}
      // O chessground guarda onde o tabuleiro está na tela; se algo acima dele sumiu, a medida antiga erraria a casa tocada.
      onPointerDownCapture={() => api.current?.state.dom.bounds.clear()}
    >
      <div ref={element} className="board__ground" />
    </div>
  );
}
