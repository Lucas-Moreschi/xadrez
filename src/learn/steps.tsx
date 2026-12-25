import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Chess, type PieceSymbol } from 'chess.js';
import { APPLAUSE, Board, LitSquares, type BoardShape, type MoveVerdict } from '../components/Board';
import { buzz } from '../components/aparelho';
import { EnterZone } from '../components/EnterZone';
import { glide } from '../components/motion';
import { useKeys } from '../components/teclas';
import { Coach, CoachContext, useCoach } from '../components/Coach';
import { MoveBar } from '../components/MoveBar';
import { PromotionPicker } from '../components/PromotionPicker';
import type { Side } from '../chess/clock';
import { destsOf, isPromotion } from '../chess/game';
import { getEngine } from '../engine/uci';
import { useI18n, type I18n, type Text } from '../i18n';
import { isSacrifice } from '../analysis/sacrifice';
import { playMove, playSound } from '../sound';
import { useSettings } from '../storage/settings';
import { useVerdictText } from '../components/TablebasePanel';
import { PuzzleBoard, type PuzzleStatus } from '../train/PuzzleBoard';
import { pickPuzzles, type Puzzle } from '../train/puzzles';
import { CONVERTED, HELD, winOf, winOfLine } from '../train/judge';
import { probe, useVerdicts } from '../train/tablebase';
import { collectFen, collectMoves } from './collect';
import { ruined, undoLast } from './spoil';
import { useVoice, VoiceSwitch } from './voice';
import type { ChoiceStep, CollectStep, ExplainStep, LineStep, MoveStep, PlayStep, PuzzlesStep, SquaresStep, Step } from './types';

export type Mode = 'learn' | 'test';

interface ViewProps<S> {
  step: S;
  mode: Mode;
  /** `correct`: acertou de primeira (só importa na prova) */
  onDone: (correct: boolean) => void;
}

/** O que é comum a todos os passos, fornecido por quem os conduz. */
export const StepChrome = createContext<{
  /** cabeçalho: voltar, título, progresso */
  head: ReactNode;
  /** "Passo 3 de 9", para o leitor de tela */
  place: string;
  /** oferece "Não sei" */
  canPass: boolean;
}>({ head: null, place: '', canPass: false });

/** O que a voz lê agora. `fen`: a posição na tela; sem ela nada acende no tabuleiro. */
interface Speech {
  text: Text;
  fen?: string;
  squares?: readonly string[];
  side?: Side;
}

/** `task`: o enunciado. O foco vai para ele a cada passo, para o teclado e o leitor de tela seguirem dali. `barTask`: no celular a barra o repete. */
function Frame({ board, bar, task, barTask = false, speech, reply, children }: { board: ReactNode; bar?: ReactNode; task: ReactNode; barTask?: boolean; speech: Speech; /** resposta que no celular vai para o balão */ reply?: { right: boolean; over: boolean; text: string }; children?: ReactNode }) {
  const { t } = useI18n();
  const { head, place } = useContext(StepChrome);
  const text = useRef<HTMLParagraphElement>(null);
  useEffect(() => text.current?.focus({ preventScroll: true }), []);
  const spot = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => glide(spot.current!), []);
  const { lit, mouth, recorded } = useVoice(speech.text, speech.fen === undefined ? null : { fen: speech.fen, squares: speech.squares, side: speech.side ?? 'w' });
  const { setSlot, value } = useCoach(mouth);
  return (
    <div className="play lesson">
      <section className="play__stage">
        <div ref={spot} className="play__board">
          <LitSquares.Provider value={lit}>{board}</LitSquares.Provider>
        </div>
        <CoachContext.Provider value={value}>{bar}</CoachContext.Provider>
      </section>
      <aside className="panel lesson__panel">
        {head}
        {recorded && <VoiceSwitch />}
        <Coach setSlot={setSlot} mouth={mouth} bar={barTask}>
          <p ref={text} tabIndex={-1} className={`lesson__text${barTask ? ' lesson__text--task' : ''}`}>
            <span className="visually-hidden">{place}. </span>
            {task}
          </p>
          {reply && (
            <p className={`fala__celular fala__celular--${reply.right ? 'right' : 'wrong'}${reply.over ? ' fala__celular--fim' : ''}`} aria-hidden="true">
              <strong>{t(reply.right ? 'bar.right' : 'bar.wrong')}</strong> {reply.text}
            </p>
          )}
        </Coach>
        {children}
      </aside>
    </div>
  );
}

function Feedback({ kind, children }: { kind: 'right' | 'wrong' | 'info'; children: ReactNode }) {
  return <p className={`feedback feedback--${kind}`}>{children}</p>;
}

/** "Não sei": conta como erro e segue, para ninguém precisar chutar no nivelamento. */
function DontKnow({ onDone }: { onDone: (correct: boolean) => void }) {
  const { t } = useI18n();
  if (!useContext(StepChrome).canPass) return null;
  return (
    <button type="button" className="btn" onClick={() => onDone(false)}>
      {t('learn.dontKnow')}
    </button>
  );
}

/** A dica quando a lição não traz uma: que peça mover. */
const pieceHint = (move: { from: string; piece: PieceSymbol } | undefined, t: I18n['t']) => (move ? { square: move.from, text: t(`learn.look.${move.piece}`, { square: move.from }) } : null);

const shapesOf = (step: { arrows?: string[]; squares?: string[] }): BoardShape[] => [
  ...(step.arrows ?? []).map((at) => ({ at, brush: 'green' as const })),
  ...(step.squares ?? []).map((at) => ({ at, brush: 'yellow' as const })),
];

const turnOf = (fen: string | undefined): Side => (fen?.split(' ')[1] === 'b' ? 'b' : 'w');
const START_PLACEMENT = '8/8/8/8/8/8/8/8';

/** Antes da resposta a voz lê o enunciado; depois, a explicação. */
const answerOf = (step: { text: Text; explain?: Text; answer?: unknown; fen?: string; orientation?: Side }, done: boolean, fen: string): Speech =>
  done && step.explain
    ? { text: step.explain, fen, squares: Array.isArray(step.answer) ? step.answer : undefined, side: step.orientation ?? turnOf(step.fen) }
    : { text: step.text };

// ---------- explicação ----------

export function ExplainView({ step, onDone }: ViewProps<ExplainStep>) {
  const { t, tx } = useI18n();
  const { settings } = useSettings();
  const shapes = useMemo(() => shapesOf(step), [step]);
  return (
    <Frame
      board={
        <Board
          fen={step.fen ?? START_PLACEMENT}
          orientation={step.orientation ?? turnOf(step.fen)}
          turn={turnOf(step.fen)}
          coordinates={settings.coordinates}
          shapes={shapes}
        />
      }
      task={tx(step.text)}
      speech={{ text: step.text, fen: step.fen ?? START_PLACEMENT, squares: step.squares, side: step.orientation ?? turnOf(step.fen) }}
    >
      <EnterZone className="actions">
        <button type="button" className="btn btn--primary btn--large" onClick={() => onDone(true)}>
          {t('learn.continue')}
        </button>
      </EnterZone>
    </Frame>
  );
}

// ---------- um lance ou uma sequência ----------

interface SequenceProps {
  fen: string;
  /** opções aceitas em cada lance da linha (índices pares são do aluno) */
  moves: string[][];
  text: Text;
  hint?: Text;
  explain?: Text;
  wrong?: Record<string, Text>;
  shown: { arrows?: string[]; squares?: string[]; orientation?: Side };
  mode: Mode;
  onDone: (correct: boolean) => void;
}

function SequenceView({ fen, moves, text, hint, explain, wrong, shown, mode, onDone }: SequenceProps) {
  const { t, tx, san: showSan } = useI18n();
  const { settings } = useSettings();
  const [played, setPlayed] = useState<string[]>([]);
  const [state, setState] = useState<'idle' | 'wrong' | 'right' | 'failed'>('idle');
  /** por que o lance errado não serve, quando a lição explica */
  const [message, setMessage] = useState<Text | null>(null);
  const [mistakes, setMistakes] = useState(0);
  /** em que ponto da linha a dica foi pedida */
  const [hintAt, setHintAt] = useState<number | null>(null);
  const [showAnswer, setShowAnswer] = useState(false);
  const [syncKey, setSyncKey] = useState(0);
  const [promotion, setPromotion] = useState<{ from: string; to: string } | null>(null);
  const [verdict, setVerdict] = useState<MoveVerdict | null>(null);
  const clean = useRef(true);

  const { chess, last } = useMemo(() => {
    const position = new Chess(fen);
    let lastMove: [string, string] | undefined;
    for (const san of played) {
      const move = position.move(san);
      lastMove = [move.from, move.to];
    }
    return { chess: position, last: lastMove };
  }, [fen, played]);

  const side = turnOf(fen);
  const finished = played.length >= moves.length;
  const myTurn = !finished && played.length % 2 === 0 && state !== 'failed';
  const sound = settings.sound;

  // Resposta do adversário, jogada sozinha.
  useEffect(() => {
    if (finished || played.length % 2 === 0) return;
    const timer = window.setTimeout(() => {
      setVerdict(null);
      setPlayed((list) => [...list, moves[list.length][0]]);
      if (sound) playSound('move');
    }, verdict?.brilliant ? APPLAUSE : 500);
    return () => window.clearTimeout(timer);
  }, [played, finished, moves, sound]); // eslint-disable-line react-hooks/exhaustive-deps

  const expected = useMemo(
    () => (finished || played.length % 2 === 1 ? undefined : chess.moves({ verbose: true }).find((m) => m.san === moves[played.length][0])),
    [finished, played, moves, chess],
  );
  // A dica escrita vale para a linha inteira. Sem ela, a dica é que peça mover, e vale só para este lance.
  const asked = hintAt !== null && (hint !== undefined || hintAt === played.length);
  const auto = asked && !hint ? pieceHint(expected, t) : null;
  const tip = asked ? (hint ? tx(hint) : (auto?.text ?? null)) : null;

  const answerShape = useMemo<BoardShape[]>(() => {
    if ((showAnswer || state === 'failed') && expected) return [{ at: expected.from + expected.to, brush: 'green' }];
    return auto ? [{ at: auto.square, brush: 'yellow' }] : [];
  }, [showAnswer, state, expected, auto?.square]);

  const tryMove = (from: string, to: string, promo?: string) => {
    const test = new Chess(chess.fen());
    let san: string;
    try {
      san = test.move({ from, to, promotion: promo }).san;
    } catch {
      return setSyncKey((key) => key + 1);
    }
    const accepted = moves[played.length].includes(san);
    setVerdict({ at: to, ok: accepted, end: accepted && played.length + 1 >= moves.length, brilliant: accepted && isSacrifice(chess.fen(), from, to, promo) });
    if (!accepted) {
      clean.current = false;
      setMistakes((n) => n + 1);
      setSyncKey((key) => key + 1);
      setMessage(wrong?.[san] ?? null);
      setState(mode === 'test' ? 'failed' : 'wrong');
      return;
    }
    if (sound) playMove(san);
    setShowAnswer(false);
    setMessage(null);
    const next = [...played, san];
    setPlayed(next);
    setState(next.length >= moves.length ? 'right' : 'idle');
  };

  const shapes = played.length === 0 && state === 'idle' && !auto && !showAnswer ? shapesOf(shown) : answerShape;
  const dests = useMemo(() => destsOf(chess), [chess]);
  const spoken = state === 'right' ? explain : state === 'idle' ? (asked ? hint : undefined) : (message ?? (asked ? hint : undefined));

  return (
    <Frame
      board={
        <>
          <Board
            fen={chess.fen()}
            orientation={shown.orientation ?? side}
            turn={chess.turn() as Side}
            movable={myTurn ? side : undefined}
            dests={dests}
            lastMove={last}
            check={chess.inCheck()}
            coordinates={settings.coordinates}
            syncKey={syncKey}
            shapes={shapes}
            verdict={verdict}
            mate={chess.isCheckmate()}
            intro={side}
            onMove={(from, to) => (isPromotion(chess, from, to) ? setPromotion({ from, to }) : tryMove(from, to))}
          />
          {promotion && (
            <PromotionPicker
              side={side}
              onCancel={() => {
                setPromotion(null);
                setSyncKey((key) => key + 1);
              }}
              onPick={(piece) => {
                const { from, to } = promotion;
                setPromotion(null);
                tryMove(from, to, piece);
              }}
            />
          )}
        </>
      }
      bar={
        <MoveBar
          task={state === 'right' || state === 'failed' ? undefined : tx(text)}
          side={side}
          kind={state === 'right' ? 'right' : state === 'wrong' || state === 'failed' ? 'wrong' : tip ? 'info' : played.length > 0 ? 'right' : undefined}
          title={tip && state === 'idle' ? t('learn.hint') : undefined}
          actions={
            <>
              {(state === 'right' || state === 'failed') && (
                <button type="button" className="btn btn--primary btn--large" onClick={() => onDone(state === 'right' && clean.current)}>
                  {t('learn.continue')}
                </button>
              )}
              {state === 'idle' && <DontKnow onDone={onDone} />}
              {mode === 'learn' && state !== 'right' && expected && !tip && (
                <button type="button" className="btn" onClick={() => (setHintAt(played.length), (clean.current = false))}>
                  {t('learn.hint')}
                </button>
              )}
              {mode === 'learn' && state !== 'right' && mistakes >= 2 && !showAnswer && (
                <button type="button" className="btn" onClick={() => setShowAnswer(true)}>
                  {t('learn.showAnswer')}
                </button>
              )}
            </>
          }
        >
          {state === 'right' && explain && tx(explain)}
          {state === 'failed' && `${tx(message ?? undefined)} ${expected ? t('learn.answerWas', { move: showSan(expected.san) }) : ''}`}
          {state === 'wrong' && `${message ? tx(message) : t('bar.again')}${tip ? ` ${tip}` : ''}`}
          {state === 'idle' && (tip ?? t(played.length > 0 ? 'bar.next' : 'bar.yourTurn'))}
        </MoveBar>
      }
      task={tx(text)}
      barTask
      speech={spoken ? { text: spoken, fen: chess.fen(), side } : { text }}
    />
  );
}

export function MoveView({ step, mode, onDone }: ViewProps<MoveStep>) {
  const moves = useMemo(() => [step.solutions], [step]);
  return (
    <SequenceView fen={step.fen} moves={moves} text={step.text} hint={step.hint} explain={step.explain} wrong={step.wrong} shown={step} mode={mode} onDone={onDone} />
  );
}

export function LineView({ step, mode, onDone }: ViewProps<LineStep>) {
  const moves = useMemo(() => step.moves.map((entry) => entry.split('|')), [step]);
  return <SequenceView fen={step.fen} moves={moves} text={step.text} hint={step.hint} explain={step.explain} shown={step} mode={mode} onDone={onDone} />;
}

// ---------- marcar casas ----------

export function SquaresView({ step, mode, onDone }: ViewProps<SquaresStep>) {
  const { t, tx } = useI18n();
  const { settings, update } = useSettings();
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [state, setState] = useState<'idle' | 'wrong' | 'right' | 'failed'>('idle');
  const [tries, setTries] = useState(0);
  const locked = state === 'right' || state === 'failed';
  const lockedRef = useRef(locked);
  lockedRef.current = locked;

  const pickedRef = useRef(picked);
  pickedRef.current = picked;
  /** o gesto começou numa casa marcada: ele desmarca por onde passa */
  const erasing = useRef(false);

  const paint = (square: string, start: boolean) => {
    if (lockedRef.current) return;
    if (start) erasing.current = pickedRef.current.has(square);
    else if (!settings.swept) update({ swept: true });
    setState('idle');
    setPicked((current) => {
      const next = new Set(current);
      if (erasing.current) next.delete(square);
      else next.add(square);
      return next;
    });
  };

  const check = () => {
    const right = picked.size === step.answer.length && step.answer.every((square) => picked.has(square));
    setTries((n) => n + 1);
    setState(right ? 'right' : mode === 'test' ? 'failed' : 'wrong');
  };

  const reveal = state === 'failed' || (state === 'wrong' && tries >= 2);
  const marks = useMemo(() => {
    const map = new Map<string, string>();
    for (const square of picked) {
      const ok = step.answer.includes(square);
      map.set(square, state === 'idle' ? 'pick' : ok ? 'pick-ok' : 'pick-bad');
    }
    if (reveal) for (const square of step.answer) if (!picked.has(square)) map.set(square, 'pick-missing');
    return map;
  }, [picked, state, reveal, step]);
  const shapes = useMemo(() => shapesOf(step), [step]);

  return (
    <Frame
      board={
        <Board
          fen={step.fen}
          orientation={step.orientation ?? turnOf(step.fen)}
          turn={turnOf(step.fen)}
          coordinates={settings.coordinates}
          shapes={shapes}
          marks={marks}
          onPaint={locked ? undefined : paint}
        />
      }
      bar={
        <MoveBar
          task={locked ? undefined : tx(step.text)}
          kind={state === 'idle' ? undefined : state === 'right' ? 'right' : 'wrong'}
          title={state === 'idle' ? t('bar.squares') : state === 'right' ? undefined : t('bar.notYet')}
          actions={
            <>
              {!locked && <DontKnow onDone={onDone} />}
              {!locked && picked.size > 0 && (
                <button type="button" className="btn btn--quiet" onClick={() => (setPicked(new Set()), setState('idle'))}>
                  {t('learn.clear')}
                </button>
              )}
              {locked ? (
                <button type="button" className="btn btn--primary btn--large" onClick={() => onDone(state === 'right' && tries === 1)}>
                  {t('learn.continue')}
                </button>
              ) : (
                <button type="button" className="btn btn--primary btn--large" onClick={check} disabled={picked.size === 0}>
                  {t('learn.check')}
                </button>
              )}
            </>
          }
        >
          {state === 'idle' && (picked.size === 0 && !settings.swept ? t('bar.sweep') : t('bar.picked', { n: picked.size }))}
          {state === 'wrong' && t(reveal ? 'learn.squaresReveal' : 'bar.squaresAgain')}
          {state === 'failed' && (step.explain ? tx(step.explain) : t('learn.squaresReveal'))}
          {state === 'right' && step.explain && tx(step.explain)}
        </MoveBar>
      }
      task={tx(step.text)}
      barTask
      speech={answerOf(step, locked, step.fen)}
    />
  );
}

// ---------- múltipla escolha ----------

export function ChoiceView({ step, mode, onDone }: ViewProps<ChoiceStep>) {
  const { t, tx } = useI18n();
  const { settings } = useSettings();
  const { canPass } = useContext(StepChrome);
  const [tried, setTried] = useState<number[]>([]);
  const solved = tried.includes(step.answer);
  const over = solved || (mode === 'test' && tried.length > 0);
  const shapes = useMemo(() => shapesOf(step), [step]);
  const lesson = step.explain ? tx(step.explain) : t(solved ? 'learn.correct' : 'learn.wrongChoice');
  const choose = (index: number) => {
    const right = index === step.answer;
    if (settings.sound) playSound(right ? 'right' : 'wrong');
    if (settings.effects) buzz(right ? 25 : [40, 50, 40]);
    setTried((list) => [...list, index]);
  };
  useKeys((key) => {
    const index = Number(key) - 1;
    if (over || !step.options[index] || tried.includes(index)) return false;
    choose(index);
    return true;
  });

  return (
    <Frame
      reply={over ? { right: solved, over, text: lesson } : tried.length > 0 ? { right: false, over, text: t('learn.tryAgain') } : undefined}
      board={
        <Board
          fen={step.fen ?? START_PLACEMENT}
          orientation={step.orientation ?? turnOf(step.fen)}
          turn={turnOf(step.fen)}
          coordinates={settings.coordinates}
          shapes={shapes}
        />
      }
      task={tx(step.text)}
      speech={answerOf(step, over, step.fen ?? START_PLACEMENT)}
    >
      <div className={`choices${over ? ' choices--fim' : ''}${step.fen ? '' : ' choices--solta'}`} role="group">
        {step.options.map((option, index) => {
          const state = !tried.includes(index) ? (over && index === step.answer ? 'right' : '') : index === step.answer ? 'right' : 'wrong';
          return (
            <button
              key={index}
              type="button"
              className={`choice${state ? ` choice--${state}` : ''}`}
              disabled={over || tried.includes(index)}
              onClick={() => choose(index)}
            >
              {tx(option)}
              {state && (
                <span className="choice__marca" aria-hidden="true">
                  {state === 'right' ? '✓' : '✗'}
                </span>
              )}
            </button>
          );
        })}
      </div>
      {/* a caixa existe antes do texto: leitor de tela só anuncia o que muda dentro dela */}
      <div role="status">
        {!over && tried.length > 0 && <Feedback kind="wrong">{t('learn.tryAgain')}</Feedback>}
        {over && (
          <Feedback kind={solved ? 'right' : 'wrong'}>
            <span className="visually-hidden">{t(solved ? 'bar.right' : 'bar.wrong')} </span>
            {lesson}
          </Feedback>
        )}
      </div>
      {!over && canPass && (
        <div className="actions">
          <DontKnow onDone={onDone} />
        </div>
      )}
      {over && (
        <EnterZone className="actions">
          <button type="button" className="btn btn--primary btn--large" onClick={() => onDone(tried[0] === step.answer)}>
            {t('learn.continue')}
          </button>
        </EnterZone>
      )}
    </Frame>
  );
}

// ---------- uma peça captura os peões ----------

export function CollectView({ step, onDone }: ViewProps<CollectStep>) {
  const { t, tx } = useI18n();
  const { settings } = useSettings();
  const [at, setAt] = useState(step.at);
  const [targets, setTargets] = useState(step.targets);
  const [moves, setMoves] = useState(0);
  const [syncKey, setSyncKey] = useState(0);
  const blocks = step.blocks ?? [];

  const done = targets.length === 0;
  const stuck = !done && ((step.maxMoves !== undefined && moves >= step.maxMoves) || collectMoves(step.piece, at, targets, blocks).length === 0);
  const dests = useMemo(
    () => (done || stuck ? new Map<string, string[]>() : new Map([[at, collectMoves(step.piece, at, targets, blocks)]])),
    [at, targets, done, stuck, step.piece, blocks],
  );
  const fen = useMemo(() => collectFen(step.piece, at, targets, blocks), [step.piece, at, targets, blocks]);

  const reset = () => {
    setAt(step.at);
    setTargets(step.targets);
    setMoves(0);
    setSyncKey((key) => key + 1);
  };

  return (
    <Frame
      board={
        <Board
          fen={fen}
          orientation="w"
          turn="w"
          movable={done || stuck ? undefined : 'w'}
          dests={dests}
          coordinates={settings.coordinates}
          syncKey={syncKey}
          onMove={(_, to) => {
            if (settings.sound) playSound(targets.includes(to) ? 'capture' : 'move');
            setAt(to);
            setTargets((list) => list.filter((square) => square !== to));
            setMoves((n) => n + 1);
          }}
        />
      }
      bar={
        <MoveBar
          task={done ? undefined : tx(step.text)}
          side="w"
          kind={done ? 'right' : stuck ? 'wrong' : undefined}
          title={stuck ? t('bar.notYet') : undefined}
          actions={
            <>
              {done && (
                <button type="button" className="btn btn--primary btn--large" onClick={() => onDone(true)}>
                  {t('learn.continue')}
                </button>
              )}
              {!done && moves > 0 && (
                <button type="button" className={`btn${stuck ? ' btn--primary btn--large' : ''}`} onClick={reset}>
                  {t('learn.restart')}
                </button>
              )}
            </>
          }
        >
          {stuck ? t('learn.collectFailed') : !done && t('bar.yourTurn')}
        </MoveBar>
      }
      task={tx(step.text)}
      barTask
      speech={{ text: step.text }}
    >
      <p className="lesson__turn">
        {step.maxMoves !== undefined ? t('learn.movesOf', { n: moves, max: step.maxMoves }) : t('learn.moves', { n: moves })}
      </p>
    </Frame>
  );
}

// ---------- jogar contra o motor até cumprir um objetivo ----------

export function PlayView({ step, onDone }: ViewProps<PlayStep>) {
  const { t, tx, count, san: showSan } = useI18n();
  const describe = useVerdictText();
  const { settings } = useSettings();
  const [played, setPlayed] = useState<string[]>([]);
  const [state, setState] = useState<'playing' | 'won' | 'failed'>('playing');
  const [failures, setFailures] = useState(0);
  /** o motor não carregou: não há quem responda */
  const [offline, setOffline] = useState(false);
  const [round, setRound] = useState(0);
  /** a peça que a dica manda mover, e em que ponto da partida ela foi pedida */
  const [tip, setTip] = useState<{ ply: number; square: string; text: string } | null>(null);
  const [syncKey, setSyncKey] = useState(0);
  const [promotion, setPromotion] = useState<{ from: string; to: string } | null>(null);
  /** casa da peça promovida, enquanto esperamos para ver se ela sobrevive à resposta */
  const promoted = useRef<string | null>(null);

  const side = turnOf(step.fen);
  const limit = step.maxMoves ?? (step.goal === 'draw' ? 20 : 40);
  const { chess, last } = useMemo(() => {
    const position = new Chess(step.fen);
    let lastMove: [string, string] | undefined;
    for (const san of played) {
      const move = position.move(san);
      lastMove = [move.from, move.to];
    }
    return { chess: position, last: lastMove };
  }, [step.fen, played]);

  const verdicts = useVerdicts(step.fen, played, side, step.tablebase ?? false);
  const slips = [...verdicts].filter(([, verdict]) => !verdict.kept);
  const lastSlip = slips.at(-1);
  /** o aviso fica na tela até a pessoa jogar o lance seguinte */
  const slip = lastSlip && played.length - lastSlip[0] <= 2 ? lastSlip : null;

  /** no fim destes, é a avaliação que diz se deu certo */
  const judged = step.goal === 'convert' || step.goal === 'hold';
  // O motor roda no aparelho e acompanha a chance de vitória: avisa quando um lance estraga a posição, mesmo sem internet.
  /** chance de vitória da pessoa depois de cada lance dela; a chave é quantos lances a partida tinha */
  const chances = useRef(new Map<number, number>());
  const [drop, setDrop] = useState<{ ply: number; san: string; from: number; to: number } | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    winOf(step.fen, controller.signal, 14).then((chance) => chance !== null && chances.current.set(0, chance), () => undefined);
    return () => controller.abort();
  }, [step.fen]);
  const costly = drop && !slip && played.length - drop.ply <= 1 ? drop : null;
  /** a partida acabou por causa do último lance: afogou, levou mate ou perdeu o peão promovido */
  const [lost, setLost] = useState(false);
  const undoTo = slip ? slip[0] : costly ? costly.ply - 1 : state === 'failed' && lost ? undoLast(played.length, chess.turn() === side) : null;

  const mine = Math.ceil(played.length / 2);
  const myTurn = state === 'playing' && chess.turn() === side && !chess.isGameOver();
  const sound = settings.sound;

  const fail = useCallback((byLastMove = false) => {
    setState('failed');
    setLost(byLastMove);
    setFailures((n) => n + 1);
  }, []);

  // Depois de cada lance: o objetivo foi cumprido? Senão, o motor responde.
  useEffect(() => {
    if (state !== 'playing' || played.length === 0) return;
    const engineToMove = chess.turn() !== side;

    if (chess.isCheckmate()) return engineToMove ? setState('won') : fail(true);
    if (chess.isGameOver()) return step.goal === 'draw' || step.goal === 'hold' ? setState('won') : fail(true);

    if (!engineToMove) {
      // O motor acabou de responder.
      if (step.goal === 'promote' && promoted.current) {
        const survived = last?.[1] !== promoted.current;
        promoted.current = null;
        return survived ? setState('won') : fail(true);
      }
      if (mine >= limit) {
        if (step.goal !== 'draw' && !judged) return fail();
        // Segurou até o fim: a tabela diz se a posição ainda é empate; sem ela, o motor diz se continua defensável.
        const controller = new AbortController();
        (step.tablebase ? probe(chess.fen()) : Promise.resolve(null))
          .then((entry) => {
            if (controller.signal.aborted) return null;
            if (!entry) return getEngine('play').search(chess.fen(), { depth: 14 }, controller.signal);
            if (entry.result === 'loss') fail();
            else setState('won');
            return null;
          })
          .then((result) => {
            if (!result) return;
            const line = result.lines[0];
            if (judged) {
              const chance = line ? winOfLine(line) : 50;
              if (chance >= (step.goal === 'convert' ? CONVERTED : HELD)) setState('won');
              else fail();
              return;
            }
            const cp = line?.mate !== undefined ? (line.mate > 0 ? 10000 : -10000) : (line?.cp ?? 0);
            if (cp >= -200) setState('won');
            else fail();
          })
          // sem conferência não há vitória: avisa e deixa tentar de novo
          .catch(() => setOffline(true));
        return () => controller.abort();
      }
      return;
    }

    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      getEngine('play')
        .search(chess.fen(), { depth: 14 }, controller.signal)
        .then((result) => {
          if (!result) return;
          const move = chess.moves({ verbose: true }).find((m) => m.from + m.to + (m.promotion ?? '') === result.bestmove);
          if (!move) return;
          if (result.lines[0]) {
            const ply = played.length;
            const now = 100 - winOfLine(result.lines[0]);
            const before = chances.current.get(ply === 1 ? 0 : ply - 2);
            chances.current.set(ply, now);
            if (before !== undefined && ruined(step.goal, before, now)) setDrop({ ply, san: played[ply - 1], from: Math.round(before), to: Math.round(now) });
          }
          if (sound) playMove(move.san);
          setPlayed((list) => [...list, move.san]);
        })
        .catch(() => setOffline(true));
    }, 350);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [played, round]); // eslint-disable-line react-hooks/exhaustive-deps

  const askTip = () => {
    const ply = played.length;
    getEngine('play')
      .search(chess.fen(), { depth: 14 })
      .then((result) => {
        const best = pieceHint(chess.moves({ verbose: true }).find((m) => result?.bestmove.startsWith(m.from + m.to)), t);
        if (best) setTip({ ply, ...best });
      })
      .catch(() => setOffline(true));
  };
  const shownTip = tip?.ply === played.length && state === 'playing' ? tip : null;

  const move = (from: string, to: string, promo?: string) => {
    const test = new Chess(chess.fen());
    try {
      const made = test.move({ from, to, promotion: promo });
      if (made.promotion) promoted.current = made.to;
      if (sound) playMove(made.san);
      setPlayed((list) => [...list, made.san]);
    } catch {
      setSyncKey((key) => key + 1);
    }
  };

  const restart = (moves: string[] = []) => {
    promoted.current = null;
    setDrop(null);
    setTip(null);
    setPlayed(moves);
    setState('playing');
    setSyncKey((key) => key + 1);
  };

  const dests = useMemo(() => destsOf(chess), [chess]);
  const tipSquare = shownTip?.square;
  const tipShape = useMemo<BoardShape[]>(() => (tipSquare ? [{ at: tipSquare, brush: 'yellow' }] : []), [tipSquare]);

  return (
    <Frame
      board={
        <>
          <Board
            fen={chess.fen()}
            orientation={step.orientation ?? side}
            turn={chess.turn() as Side}
            movable={myTurn ? side : undefined}
            dests={dests}
            lastMove={last}
            check={chess.inCheck()}
            coordinates={settings.coordinates}
            syncKey={syncKey}
            mate={chess.isCheckmate()}
            intro={side}
            shapes={tipShape}
            onMove={(from, to) => (isPromotion(chess, from, to) ? setPromotion({ from, to }) : move(from, to))}
          />
          {promotion && (
            <PromotionPicker
              side={side}
              onCancel={() => {
                setPromotion(null);
                setSyncKey((key) => key + 1);
              }}
              onPick={(piece) => {
                const { from, to } = promotion;
                setPromotion(null);
                move(from, to, piece);
              }}
            />
          )}
        </>
      }
      bar={
        <MoveBar
          task={state === 'won' ? undefined : tx(step.text)}
          side={side}
          kind={state === 'won' ? 'right' : state === 'failed' || slip || costly ? 'wrong' : shownTip ? 'info' : undefined}
          title={state !== 'won' && (state === 'failed' || slip || costly) ? t(state === 'failed' ? 'bar.notYet' : 'bar.careful') : shownTip ? t('learn.hint') : undefined}
          actions={
            <>
              {state === 'won' && (
                <button type="button" className="btn btn--primary btn--large" onClick={() => onDone(true)}>
                  {t('learn.continue')}
                </button>
              )}
              {state !== 'won' && undoTo !== null && (
                <button type="button" className="btn btn--primary btn--large" onClick={() => restart(played.slice(0, undoTo))}>
                  {t('table.takeBack')}
                </button>
              )}
              {state !== 'won' && played.length > 0 && (
                <button type="button" className={`btn${state === 'failed' && undoTo === null ? ' btn--primary btn--large' : ''}`} onClick={() => restart()}>
                  {t('learn.restart')}
                </button>
              )}
              {myTurn && !shownTip && !offline && undoTo === null && (
                <button type="button" className="btn" onClick={askTip}>
                  {t('learn.hint')}
                </button>
              )}
              {offline && (
                <button type="button" className="btn" onClick={() => (setOffline(false), setRound((n) => n + 1))}>
                  {t('common.retry')}
                </button>
              )}
              {((state === 'failed' && failures >= 2) || offline) && (
                <button type="button" className="btn btn--quiet" onClick={() => onDone(false)}>
                  {t('learn.skip')}
                </button>
              )}
            </>
          }
        >
          {state === 'won' && step.explain && tx(step.explain)}
          {state !== 'won' && slip && `${describe(slip[1])} `}
          {state !== 'won' && costly && `${t('learn.costly', { move: showSan(costly.san), from: costly.from, to: costly.to })} `}
          {state === 'failed' && t(chess.isStalemate() && step.goal !== 'draw' ? 'learn.playStalemate' : `learn.playFailed.${step.goal}`)}
          {offline && t('learn.engineOffline')}
          {state === 'playing' && !slip && !costly && !offline && (shownTip?.text ?? t(myTurn ? 'bar.yourTurn' : 'bar.wait'))}
        </MoveBar>
      }
      task={tx(step.text)}
      barTask
      speech={answerOf(step, state === 'won', chess.fen())}
    >
      <p className="lesson__turn">
        {t(`learn.goal.${step.goal}`)} {t('learn.movesOf', { n: mine, max: limit })}
      </p>
      {state === 'won' && verdicts.size > 0 && (
        <p className="field__note">
          {slips.length === 0 ? t('table.clean', { n: verdicts.size }) : count('table.slips', slips.length, { moves: slips.map(([, verdict]) => showSan(verdict.san)).join(', ') })}
        </p>
      )}
    </Frame>
  );
}

// ---------- problemas do banco ----------

export function PuzzlesView({ step, onDone }: ViewProps<PuzzlesStep>) {
  const { t, tx, count } = useI18n();
  const [puzzles, setPuzzles] = useState<Puzzle[] | null | 'error'>(null);
  const [index, setIndex] = useState(0);
  const [status, setStatus] = useState<PuzzleStatus>('playing');
  const [side, setSide] = useState<Side>('w');
  const [reveal, setReveal] = useState(0);
  const [hint, setHint] = useState(0);
  const [over, setOver] = useState(false);
  const [solved, setSolved] = useState(0);

  useEffect(() => {
    let alive = true;
    pickPuzzles({ themes: step.themes, rating: step.rating, count: step.count }).then(
      (list) => alive && setPuzzles(list.length > 0 ? list : 'error'),
      () => alive && setPuzzles('error'),
    );
    return () => {
      alive = false;
    };
  }, [step]);

  const { head } = useContext(StepChrome);
  if (puzzles === null || puzzles === 'error') {
    return (
      <div className="play lesson">
        <section className="play__stage" />
        <aside className="panel lesson__panel">
          {head}
          <p className="lesson__text">{tx(step.text)}</p>
          {puzzles === 'error' && (
            <>
              <Feedback kind="info">{t('learn.puzzlesUnavailable')}</Feedback>
              <div className="actions">
                <button type="button" className="btn btn--primary btn--large" onClick={() => onDone(false)}>
                  {t('learn.continue')}
                </button>
              </div>
            </>
          )}
        </aside>
      </div>
    );
  }

  const puzzle = puzzles[index];
  const isLast = index + 1 >= puzzles.length;
  const next = () => {
    if (isLast) return onDone(true);
    setIndex(index + 1);
    setStatus('playing');
    setReveal(0);
    setHint(0);
    setOver(false);
  };

  return (
    <Frame
      board={
        <PuzzleBoard
          key={puzzle.id}
          puzzle={puzzle}
          reveal={reveal}
          hint={hint}
          onStatus={(value, who) => (setStatus(value), setSide(who))}
          onDone={(result) => {
            setOver(true);
            if (result.clean) setSolved((n) => n + 1);
          }}
        />
      }
      bar={
        <MoveBar
          task={over ? undefined : tx(step.text)}
          side={side}
          kind={status === 'solved' || status === 'next' ? 'right' : status === 'wrong' && !over ? 'wrong' : status === 'shown' ? 'info' : undefined}
          title={status === 'shown' ? t('learn.solutionShown') : undefined}
          actions={
            over ? (
              <button type="button" className="btn btn--primary btn--large" onClick={next}>
                {t(isLast ? 'learn.continue' : 'learn.nextPuzzle')}
              </button>
            ) : (
              <>
                <button type="button" className="btn" onClick={() => setHint((n) => n + 1)}>
                  {t('learn.hint')}
                </button>
                <button type="button" className="btn" onClick={() => setReveal((n) => n + 1)}>
                  {t('learn.showAnswer')}
                </button>
              </>
            )
          }
        >
          {status === 'playing' && t('bar.yourTurn')}
          {status === 'next' && t('bar.next')}
          {status === 'wrong' && !over && t('bar.again')}
        </MoveBar>
      }
      task={tx(step.text)}
      barTask
      speech={{ text: step.text }}
    >
      <p className="lesson__turn">
        {t('learn.puzzleOf', { n: index + 1, total: puzzles.length })}
      </p>
      {over && isLast && <p className="fineprint">{count('learn.puzzlesSolved', solved)}</p>}
    </Frame>
  );
}

export function StepView({ step, mode, onDone }: ViewProps<Step>) {
  switch (step.type) {
    case 'explain':
      return <ExplainView step={step} mode={mode} onDone={onDone} />;
    case 'move':
      return <MoveView step={step} mode={mode} onDone={onDone} />;
    case 'line':
      return <LineView step={step} mode={mode} onDone={onDone} />;
    case 'squares':
      return <SquaresView step={step} mode={mode} onDone={onDone} />;
    case 'choice':
      return <ChoiceView step={step} mode={mode} onDone={onDone} />;
    case 'collect':
      return <CollectView step={step} mode={mode} onDone={onDone} />;
    case 'play':
      return <PlayView step={step} mode={mode} onDone={onDone} />;
    case 'puzzles':
      return <PuzzlesView step={step} mode={mode} onDone={onDone} />;
  }
}
