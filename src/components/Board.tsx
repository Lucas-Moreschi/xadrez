import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent, type SyntheticEvent } from 'react';
import { Chessground } from '@lichess-org/chessground';
import type { Api } from '@lichess-org/chessground/api';
import { isDraggable } from '@lichess-org/chessground/board';
import { cancel as cancelDrag } from '@lichess-org/chessground/drag';
import type { DrawShape } from '@lichess-org/chessground/draw';
import type { Key } from '@lichess-org/chessground/types';
import type { MoveClass } from '../analysis/review';
import type { Side } from '../chess/clock';
import { useI18n } from '../i18n';
import { playClass, playSound } from '../sound';
import { useSettings } from '../storage/settings';
import '../styles/partida.css';
import { buzz } from './aparelho';
import { BoardGrid, describeChange } from './BoardGrid';
import { descend, sceneKey } from './camera';
import { classArt } from './ClassIcon';
import { calm } from './motion';
import { swing, type Swing } from './sway';
import { squareAt, squaresAlong } from './sweep';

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
  /** o lance certo entregou uma peça: em vez do ✓, o selo de brilhante e o estouro */
  brilliant?: boolean;
}

/** Quanto o adversário espera para responder a um lance brilhante, para o estouro ser visto. */
export const APPLAUSE = 1300;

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
  /**
   * Marcar casas: tocar numa, ou segurar e arrastar por várias. `start` vem na primeira de cada gesto.
   * Enquanto existe, o tabuleiro é só para marcar: as peças não se movem e arrastar o dedo nele não rola a página.
   */
  onPaint?: (square: string, start: boolean) => void;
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

/** Casas que a voz da lição está citando agora. */
export const LitSquares = createContext<readonly string[]>([]);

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

const toBadge = ({ at, kind }: { at: string; kind: MoveClass }): DrawShape => ({
  orig: at as Key,
  customSvg: {
    html: `<g transform="translate(80 20)"><g class="selo">${classArt(kind)}</g></g>`,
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

/** Só os lances que decidem a partida ganham efeito; se todo lance brilhasse, nenhum chamaria atenção. */
const BURSTS: Partial<Record<MoveClass, number>> = { brilliant: 18, great: 10, blunder: 0 };

/** Estouro em volta da casa: clarão, anel e faíscas. Fica por cima do tabuleiro e não recebe cliques. */
function Burst({ at, kind, orientation }: { at: string; kind: MoveClass; orientation: Side }) {
  const { t } = useI18n();
  const file = at.charCodeAt(0) - 97;
  const rank = Number(at[1]) - 1;
  const [x, y] = orientation === 'w' ? [file, 7 - rank] : [7 - file, rank];
  const sparks = BURSTS[kind] ?? 0;
  return (
    <div className={`estouro estouro--${kind}`} aria-hidden="true">
      <span className="estouro__casa" style={{ left: `${x * 12.5}%`, top: `${y * 12.5}%` }}>
        <i className="estouro__clarao" />
        <i className="estouro__anel" />
        {Array.from({ length: sparks }, (_, i) => (
          <i key={i} className="estouro__faisca" style={{ '--giro': `${(360 / sparks) * i + (i % 3) * 6}deg`, '--longe': `${150 + (i % 4) * 45}%` } as CSSProperties} />
        ))}
      </span>
      {kind === 'brilliant' && (
        <strong className="estouro__nome" style={{ left: `${Math.min(80, Math.max(20, x * 12.5 + 6.25))}%`, top: `${y < 2 ? y * 12.5 + 15 : y * 12.5 - 9}%` }}>
          {t('class.brilliant')}!
        </strong>
      )}
    </div>
  );
}

const NO_DESTS = new Map<string, string[]>();

/** O ponteiro vira mão em cima de peça que se pode pegar, fecha enquanto segura, e a peça segura balança com o movimento. */
function holdPieces(ground: Api, board: HTMLElement): () => void {
  const root = document.documentElement;
  const { state } = ground;
  let frame = 0;
  const hover = (event: MouseEvent) => {
    if (frame) return;
    const key = state.movable.color ? ground.getKeyAtDomPos([event.clientX, event.clientY]) : undefined;
    // sem peças para mover (marcar casas, só olhar), vale o ponteiro de sempre
    if (!state.movable.color) delete board.dataset.mao;
    else if (key && isDraggable(state, key)) board.dataset.mao = 'pega';
    else board.dataset.mao = key && state.selected && state.movable.dests?.get(state.selected)?.includes(key) ? 'vai' : 'nada';
  };
  const release = () => {
    cancelAnimationFrame(frame);
    frame = 0;
    delete root.dataset.segura;
  };
  const grab = () => {
    const held = state.draggable.current;
    if (!held || frame) return;
    root.dataset.segura = '';
    const still = calm();
    let sway: Swing = { angle: 0, speed: 0 };
    let x = held.pos[0];
    let before = performance.now();
    const follow = (now: number) => {
      const current = state.draggable.current;
      const piece = held.element;
      if (current !== held) {
        if (typeof piece !== 'function') piece.style.removeProperty('--balanco');
        release();
        return;
      }
      const seconds = (now - before) / 1000;
      if (!still && seconds > 0 && typeof piece !== 'function') {
        sway = swing(sway, (held.pos[0] - x) / (state.dom.bounds().width / 8) / seconds, seconds);
        piece.style.setProperty('--balanco', `${sway.angle.toFixed(2)}deg`);
      }
      x = held.pos[0];
      before = now;
      frame = requestAnimationFrame(follow);
    };
    frame = requestAnimationFrame(follow);
  };
  // o chessground escuta no tabuleiro, que fica dentro deste elemento: quando o evento chega aqui, a peça já está na mão
  board.addEventListener('mousemove', hover);
  board.addEventListener('mousedown', grab);
  board.addEventListener('touchstart', grab, { passive: true });
  return () => {
    release();
    board.removeEventListener('mousemove', hover);
    board.removeEventListener('mousedown', grab);
    board.removeEventListener('touchstart', grab);
  };
}

/** O tabuleiro do Lichess (chessground) embrulhado para o React. Ele só desenha; as regras ficam fora. */
export function Board(props: BoardProps) {
  const element = useRef<HTMLDivElement>(null);
  const api = useRef<Api | null>(null);
  const onMove = useRef(props.onMove);
  onMove.current = props.onMove;
  const onSelect = useRef(props.onSelect);
  onSelect.current = props.onSelect;
  const onPaint = useRef(props.onPaint);
  onPaint.current = props.onPaint;

  useEffect(() => {
    const ground = Chessground(element.current!, {
      animation: { enabled: !calm(), duration: 180 },
      highlight: { lastMove: true, check: true },
      coordinates: false, // as letras e os números ficam na moldura
      movable: {
        free: false,
        showDests: true,
        events: { after: (from, to) => onMove.current?.(from, to) },
      },
      draggable: { showGhost: true },
      events: { select: (key) => (onPaint.current ? onPaint.current(key, true) : onSelect.current?.(key)) },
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
    const letGo = holdPieces(ground, element.current!);
    window.addEventListener('mousedown', onDown, true);
    window.addEventListener('contextmenu', onMenu, true);
    return () => {
      letGo();
      window.removeEventListener('mousedown', onDown, true);
      window.removeEventListener('contextmenu', onMenu, true);
      ground.destroy();
      api.current = null;
    };
  }, []);

  const { fen, orientation, turn, movable, dests, lastMove, check, coordinates, syncKey, shapes, marks, free, verdict, intro, mate } = props;
  const badge = useMemo(() => props.badge ?? (verdict?.brilliant ? { at: verdict.at, kind: 'brilliant' as const } : null), [props.badge, verdict]);
  const frame = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => descend(frame.current!, sceneKey(fen, orientation)), []); // eslint-disable-line react-hooks/exhaustive-deps

  // Efeito do lance brilhante e parecidos. A posição em que a tela abre não estoura: ninguém fez o lance agora.
  const { settings } = useSettings();
  const [burst, setBurst] = useState<{ at: string; kind: MoveClass; key: string } | null>(null);
  const seen = useRef(fen);
  useEffect(() => {
    if (seen.current === fen) return;
    seen.current = fen;
    setBurst(badge && badge.kind in BURSTS && settings.effects && !calm() ? { ...badge, key: fen } : null);
  }, [fen, badge, settings.effects]);
  useEffect(() => {
    if (!burst) return;
    const timer = window.setTimeout(() => setBurst(null), 1500);
    return () => window.clearTimeout(timer);
  }, [burst]);

  const [wave, setWave] = useState<string | null>(null);
  const sound = settings.sound;
  useEffect(() => {
    if (verdict?.brilliant && sound) playClass('brilliant');
    else if (verdict && sound && (!verdict.ok || verdict.end)) playSound(verdict.ok ? 'right' : 'wrong');
  }, [verdict]); // eslint-disable-line react-hooks/exhaustive-deps
  const feel = settings.effects;
  useEffect(() => {
    if (feel && verdict && (!verdict.ok || verdict.end)) buzz(verdict.brilliant ? [20, 40, 20, 40, 60] : verdict.ok ? 25 : [40, 50, 40]);
  }, [verdict]); // eslint-disable-line react-hooks/exhaustive-deps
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
  const lit = useContext(LitSquares);
  const custom = useMemo(() => {
    if (!wave && !marks && lit.length === 0) return undefined;
    const classes = new Map([...(wave ? waveFrom(wave) : []), ...(marks ?? [])]);
    for (const square of lit) classes.set(square, `${classes.get(square) ?? ''} citada`.trim());
    return classes;
  }, [wave, marks, lit]);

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
      movable: {
        free: free ?? false,
        color: movable === 'both' ? 'both' : movable ? color(movable) : undefined,
        dests: free ? undefined : ((dests ?? NO_DESTS) as Map<Key, Key[]>),
      },
      // Pré-lance: o usuário pode deixar um lance marcado enquanto o adversário pensa.
      premovable: { enabled: movable === 'w' || movable === 'b' },
      highlight: { lastMove: true, check: true, custom: custom as Map<Key, string> | undefined },
    });
    ground.setAutoShapes([...(shapes ?? []).map(toShape), ...(verdict && !verdict.brilliant ? [toVerdict(verdict)] : []), ...(badge ? [toBadge(badge)] : [])]);
    if ((movable === 'w' || movable === 'b') && movable === turn) ground.playPremove();
    else if (movable === undefined) ground.cancelPremove();
  }, [fen, orientation, turn, movable, dests, lastMove, check, syncKey, shapes, custom, free, verdict, badge]);

  // Quem não vê o tabuleiro fica sabendo do lance aqui. Às cegas quem conta é o painel, com o lance escrito.
  const { t } = useI18n();
  const [spoken, setSpoken] = useState('');
  const told = useRef(fen);
  useEffect(() => {
    const before = told.current;
    if (before === fen) return;
    told.current = fen;
    // O adversário respondeu: um toque leve chama quem olhou para o lado; xeque chama mais.
    if (feel && movable === turn && lastMove) buzz(check ? [20, 30, 20] : 12);
    setSpoken(props.blind ? '' : describeChange({ t }, before, { fen, lastMove, check, mate, yourTurn: movable === turn }));
  }, [fen]); // eslint-disable-line react-hooks/exhaustive-deps

  const pick = useCallback((square: string) => {
    const ground = api.current;
    if (!ground) return undefined;
    ground.selectSquare(ground.state.selected === square ? null : (square as Key));
    return ground.state.selected;
  }, []);
  const unpick = useCallback(() => api.current?.cancelMove(), []);
  const painting = props.onPaint !== undefined;
  const stopPainting = useRef<(() => void) | null>(null);
  useEffect(() => () => stopPainting.current?.(), [painting]);
  const startPainting = (event: PointerEvent) => {
    if (!painting || event.button !== 0 || !event.isPrimary) return;
    const box = element.current!.querySelector('cg-board')!.getBoundingClientRect();
    const place = (at: { clientX: number; clientY: number }): [number, number] => [((at.clientX - box.left) / box.width) * 8, ((at.clientY - box.top) / box.height) * 8];
    let last = place(event);
    const first = squareAt(...last, orientation);
    if (!first) return;
    let square = first;
    onPaint.current?.(first, true);
    const move = (next: globalThis.PointerEvent) => {
      if (next.pointerId !== event.pointerId) return;
      const now = place(next);
      for (const entered of squaresAlong(last, now, orientation)) {
        if (entered !== square) onPaint.current?.(entered, false);
        square = entered;
      }
      last = now;
    };
    const stop = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', stop);
      window.removeEventListener('pointercancel', stop);
      stopPainting.current = null;
    };
    stopPainting.current?.();
    stopPainting.current = stop;
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', stop);
    window.addEventListener('pointercancel', stop);
  };
  /** Quem marca casas é o gesto acima; o tabuleiro não pode contar o mesmo toque de novo. */
  const keepFromBoard = (event: SyntheticEvent) => {
    if (!painting || ('button' in event && event.button !== 0)) return;
    event.stopPropagation();
  };

  const files = orientation === 'w' ? 'abcdefgh' : 'hgfedcba';
  const ranks = orientation === 'w' ? '87654321' : '12345678';

  return (
    <div
      ref={frame}
      className={`board${coordinates === false ? '' : ' board--coords'}${painting ? ' board--marcar' : ''}${props.blind ? ' board--blind' : presenting ? ` board--intro-${presenting}` : ''}${mate ? ` board--mate-${turn}` : ''}`}
      onContextMenu={(event) => event.preventDefault()}
      // O chessground guarda onde o tabuleiro está na tela; se algo acima dele sumiu, a medida antiga erraria a casa tocada.
      onPointerDownCapture={() => api.current?.state.dom.bounds.clear()}
      onPointerDown={startPainting}
      onMouseDownCapture={keepFromBoard}
      onTouchStartCapture={keepFromBoard}
    >
      <div className="board__area">
        <div ref={element} className="board__ground" aria-hidden="true" />
        {burst && <Burst key={burst.key} at={burst.at} kind={burst.kind} orientation={orientation} />}
        <BoardGrid fen={fen} orientation={orientation} blind={props.blind} dests={dests} onPick={pick} onCancel={unpick} />
        {coordinates !== false && (
          <>
            <div className="board__coords board__coords--ranks" aria-hidden="true">
              {[...ranks].map((name) => (
                <span key={name}>{name}</span>
              ))}
            </div>
            <div className="board__coords board__coords--files" aria-hidden="true">
              {[...files].map((name) => (
                <span key={name}>{name}</span>
              ))}
            </div>
          </>
        )}
      </div>
      <p className="visually-hidden" role="status">
        {spoken}
      </p>
    </div>
  );
}
