import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Chessground } from '@lichess-org/chessground';
import type { Api } from '@lichess-org/chessground/api';
import { cancel as cancelDrag } from '@lichess-org/chessground/drag';
import type { DrawShape } from '@lichess-org/chessground/draw';
import type { Key } from '@lichess-org/chessground/types';
import { CLASS_GLYPH, type MoveClass } from '../analysis/review';
import type { Side } from '../chess/clock';
import { descend, sceneKey } from './camera';
import { calm } from './motion';

/** Seta ("e2e4") ou círculo ("e4") desenhado por cima do tabuleiro. */
export interface BoardShape {
  /** "e2e4" desenha uma seta; "e4" desenha um círculo */
  at: string;
  brush?: 'green' | 'red' | 'blue' | 'yellow';
}

export interface MoveVerdict {
  at: string;
  ok: boolean;
  /** foi o último lance do exercício: as casas acendem em onda a partir dele */
  end?: boolean;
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
  /** classificação do último lance na revisão, no canto da casa: brilhante, melhor lance, erro... */
  badge?: { at: string; kind: MoveClass } | null;
  /** quem está na vez levou mate: o rei tomba */
  mate?: boolean;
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

/** Classes sem sinal de anotação ganham desenho: estrela, joinha, visto e livro. */
const BADGE_ART: Partial<Record<MoveClass, string>> = {
  best: '<path d="M0-11l3.2 7 7.6.8-5.7 5.1 1.7 7.5L0 5.5l-6.8 3.9 1.7-7.5-5.7-5.1 7.6-.8z" fill="#fff"/>',
  excellent: '<path d="M-9-1h4v10h-4zM-3 9V-1l4-9c2.6 0 3.4 2 2.8 4L3-2h6c1.6 0 2.2 1.4 1.8 2.8L9 7.4C8.700 8.500 8 9 7 9z" fill="#fff"/>',
  good: '<path d="M-8 0l5.500 6L8-6" fill="none" stroke="#fff" stroke-width="4.500" stroke-linecap="round" stroke-linejoin="round"/>',
  book: '<path d="M-10-7c4-1.500 7-1 9 1V8c-2-2-5-2.500-9-1zM10-7c-4-1.500-7-1-9 1V8c2-2 5-2.500 9-1z" fill="#fff"/>',
};

const toBadge = ({ at, kind }: { at: string; kind: MoveClass }): DrawShape => ({
  orig: at as Key,
  customSvg: {
    html: `<g transform="translate(80 20)"><g class="selo"><circle r="19" style="fill:var(--c-${kind})" stroke="#fff" stroke-width="3"/>${
      BADGE_ART[kind] ?? `<text y="8.5" text-anchor="middle" fill="#fff" font-size="25" font-weight="800" letter-spacing="-1">${CLASS_GLYPH[kind] ?? ''}</text>`
    }</g></g>`,
    center: 'orig',
  },
});

/** Onda de casas acesas a partir de uma, para os lados. O número da classe é a distância. */
function waveFrom(square: string): Map<string, string> {
  const wave = new Map<string, string>();
  for (const file of 'abcdefgh') {
    for (let rank = 1; rank <= 8; rank++) {
      const distance = Math.max(Math.abs(file.charCodeAt(0) - square.charCodeAt(0)), Math.abs(rank - Number(square[1])));
      if (distance > 0) wave.set(`${file}${rank}`, `onda onda-${distance}`);
    }
  }
  return wave;
}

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
    const ground = Chessground(element.current!, {
      animation: { enabled: !calm(), duration: 180 },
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

    // Botão direito desiste do lance: solta a peça que está na mão, desmarca a escolhida e apaga o pré-lance.
    // Vale na janela toda, porque quem arrasta pode estar com o mouse fora do tabuleiro.
    let cancelled = false;
    const onDown = (event: MouseEvent) => {
      cancelled = false;
      if (event.button !== 2) return;
      const { state } = ground;
      if (!state.draggable.current && !state.selected && !state.premovable.current) return;
      cancelled = true;
      event.preventDefault();
      event.stopPropagation(); // senão o mesmo clique já começaria a desenhar uma seta
      cancelDrag(state);
      ground.cancelMove();
    };
    // O menu do navegador vem depois, ao soltar o botão.
    const onMenu = (event: MouseEvent) => {
      if (cancelled || ground.state.draggable.current) event.preventDefault();
      cancelled = false;
    };
    window.addEventListener('mousedown', onDown, true);
    window.addEventListener('contextmenu', onMenu, true);
    return () => {
      window.removeEventListener('mousedown', onDown, true);
      window.removeEventListener('contextmenu', onMenu, true);
      ground.destroy();
      api.current = null;
    };
  }, []);

  const { fen, orientation, turn, movable, dests, lastMove, check, coordinates, syncKey, shapes, marks, free, verdict, intro, mate, badge } = props;
  const frame = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => descend(frame.current!, sceneKey(fen, orientation)), []); // eslint-disable-line react-hooks/exhaustive-deps

  const [wave, setWave] = useState<string | null>(null);
  useEffect(() => {
    setWave(null);
    if (!verdict || calm()) return;
    if (!verdict.ok) {
      // Lance errado: as peças balançam. A moldura fica parada.
      element.current?.animate([{ translate: '0' }, { translate: '-1%' }, { translate: '0.8%' }, { translate: '-0.4%' }, { translate: '0' }], { duration: 260 });
    } else if (verdict.end) {
      setWave(verdict.at);
      const timer = window.setTimeout(() => setWave(null), 900);
      return () => window.clearTimeout(timer);
    }
  }, [verdict]);
  const custom = useMemo(() => (wave ? new Map([...waveFrom(wave), ...(marks ?? [])]) : marks ? new Map(marks) : undefined), [wave, marks]);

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
      highlight: { lastMove: true, check: true, custom: custom as Map<Key, string> | undefined },
    });
    ground.setAutoShapes([...(shapes ?? []).map(toShape), ...(verdict ? [toVerdict(verdict)] : []), ...(badge ? [toBadge(badge)] : [])]);
    if ((movable === 'w' || movable === 'b') && movable === turn) ground.playPremove();
    else if (movable === undefined) ground.cancelPremove();
  }, [fen, orientation, turn, movable, dests, lastMove, check, coordinates, syncKey, shapes, custom, free, verdict, badge]);

  return (
    <div
      ref={frame}
      className={`board${props.blind ? ' board--blind' : presenting ? ` board--intro-${presenting}` : ''}${mate ? ` board--mate-${turn}` : ''}`}
      onContextMenu={(event) => event.preventDefault()}
      // O chessground guarda onde o tabuleiro está na tela; se algo acima dele sumiu, a medida antiga erraria a casa tocada.
      onPointerDownCapture={() => api.current?.state.dom.bounds.clear()}
    >
      <div ref={element} className="board__ground" />
    </div>
  );
}
