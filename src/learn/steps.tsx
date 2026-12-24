import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Chess } from 'chess.js';
import { Board, type BoardShape, type MoveVerdict } from '../components/Board';
import { EnterZone } from '../components/EnterZone';
import { MoveBar } from '../components/MoveBar';
import { PromotionPicker } from '../components/PromotionPicker';
import type { Side } from '../chess/clock';
import { destsOf, isPromotion } from '../chess/game';
import { getEngine } from '../engine/uci';
import { useI18n, type Text } from '../i18n';
import { playSound } from '../sound';
import { useSettings } from '../storage/settings';
import { useVerdictText } from '../components/TablebasePanel';
import { PuzzleBoard, type PuzzleStatus } from '../train/PuzzleBoard';
import { pickPuzzles, type Puzzle } from '../train/puzzles';
import { CONVERTED, HELD, isCostly, winOf, winOfLine } from '../train/judge';
import { probe, useVerdicts } from '../train/tablebase';
import { collectFen, collectMoves } from './collect';
import type { ChoiceStep, CollectStep, ExplainStep, LineStep, MoveStep, PlayStep, PuzzlesStep, SquaresStep, Step } from './types';

export type Mode = 'learn' | 'test';

interface ViewProps<S> {
  step: S;
  mode: Mode;
  /** `correct`: acertou de primeira (só importa na prova) */
  onDone: (correct: boolean) => void;
}

/** Cabeçalho comum (voltar, título, progresso), fornecido por quem conduz os passos. */
export const StepChrome = createContext<ReactNode>(null);

function Frame({ board, bar, children }: { board: ReactNode; bar?: ReactNode; children: ReactNode }) {
  const chrome = useContext(StepChrome);
  return (
    <div className="play lesson">
      <section className="play__stage">
        <div className="play__board">{board}</div>
        {bar}
      </section>
      <aside className="panel lesson__panel">
        {chrome}
        {children}
      </aside>
    </div>
  );
}

function Feedback({ kind, children }: { kind: 'right' | 'wrong' | 'info'; children: ReactNode }) {
  return (
    <p className={`feedback feedback--${kind}`} role="status">
      {children}
    </p>
  );
}

const shapesOf = (step: { arrows?: string[]; squares?: string[] }): BoardShape[] => [
  ...(step.arrows ?? []).map((at) => ({ at, brush: 'green' as const })),
  ...(step.squares ?? []).map((at) => ({ at, brush: 'yellow' as const })),
];

const turnOf = (fen: string | undefined): Side => (fen?.split(' ')[1] === 'b' ? 'b' : 'w');
const START_PLACEMENT = '8/8/8/8/8/8/8/8';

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
    >
      <p className="lesson__text">{tx(step.text)}</p>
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
  const [message, setMessage] = useState<string | null>(null);
  const [mistakes, setMistakes] = useState(0);
  const [showHint, setShowHint] = useState(false);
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
    }, 500);
    return () => window.clearTimeout(timer);
  }, [played, finished, moves, sound]);

  const answerShape = useMemo<BoardShape[]>(() => {
    if (!(showAnswer || state === 'failed') || finished || played.length % 2 === 1) return [];
    const expected = moves[played.length][0];
    const move = chess.moves({ verbose: true }).find((m) => m.san === expected);
    return move ? [{ at: move.from + move.to, brush: 'green' }] : [];
  }, [showAnswer, state, finished, played, moves, chess]);

  const tryMove = (from: string, to: string, promo?: string) => {
    const test = new Chess(chess.fen());
    let san: string;
    try {
      san = test.move({ from, to, promotion: promo }).san;
    } catch {
      return setSyncKey((key) => key + 1);
    }
    const accepted = moves[played.length].includes(san);
    setVerdict({ at: to, ok: accepted, end: accepted && played.length + 1 >= moves.length });
    if (!accepted) {
      clean.current = false;
      setMistakes((n) => n + 1);
      setSyncKey((key) => key + 1);
      setMessage(wrong?.[san] ? tx(wrong[san]) : null);
      setState(mode === 'test' ? 'failed' : 'wrong');
      return;
    }
    if (sound) playSound(/[+#]/.test(san) ? 'check' : san.includes('x') ? 'capture' : 'move');
    setShowAnswer(false);
    setMessage(null);
    const next = [...played, san];
    setPlayed(next);
    setState(next.length >= moves.length ? 'right' : 'idle');
  };

  const shapes = played.length === 0 && state === 'idle' ? shapesOf(shown) : answerShape;
  const dests = useMemo(() => destsOf(chess), [chess]);
  const expectedSan = !finished && played.length % 2 === 0 ? moves[played.length][0] : null;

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
          kind={state === 'right' ? 'right' : state === 'wrong' || state === 'failed' ? 'wrong' : showHint && hint ? 'info' : played.length > 0 ? 'right' : undefined}
          title={showHint && hint && state === 'idle' ? t('learn.hint') : undefined}
          actions={
            <>
              {(state === 'right' || state === 'failed') && (
                <button type="button" className="btn btn--primary btn--large" onClick={() => onDone(state === 'right' && clean.current)}>
                  {t('learn.continue')}
                </button>
              )}
              {mode === 'learn' && state !== 'right' && hint && !showHint && (
                <button type="button" className="btn" onClick={() => (setShowHint(true), (clean.current = false))}>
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
          {state === 'failed' && `${message ?? ''} ${expectedSan ? t('learn.answerWas', { move: showSan(expectedSan) }) : ''}`}
          {state === 'wrong' && `${message ?? t('bar.again')}${showHint && hint ? ` ${tx(hint)}` : ''}`}
          {state === 'idle' && (showHint && hint ? tx(hint) : t(played.length > 0 ? 'bar.next' : 'bar.yourTurn'))}
        </MoveBar>
      }
    >
      <p className="lesson__text lesson__text--task">{tx(text)}</p>
    </Frame>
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
  const { settings } = useSettings();
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [state, setState] = useState<'idle' | 'wrong' | 'right' | 'failed'>('idle');
  const [tries, setTries] = useState(0);
  const locked = state === 'right' || state === 'failed';
  const lockedRef = useRef(locked);
  lockedRef.current = locked;

  const toggle = useCallback((square: string) => {
    if (lockedRef.current) return;
    setState('idle');
    setPicked((current) => {
      const next = new Set(current);
      if (!next.delete(square)) next.add(square);
      return next;
    });
  }, []);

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
          onSelect={toggle}
        />
      }
      bar={
        <MoveBar
          task={locked ? undefined : tx(step.text)}
          kind={state === 'idle' ? undefined : state === 'right' ? 'right' : 'wrong'}
          title={state === 'idle' ? t('bar.squares') : state === 'right' ? undefined : t('bar.notYet')}
          actions={
            <>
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
          {state === 'idle' && t('bar.picked', { n: picked.size })}
          {state === 'wrong' && t(reveal ? 'learn.squaresReveal' : 'bar.squaresAgain')}
          {state === 'failed' && (step.explain ? tx(step.explain) : t('learn.squaresReveal'))}
          {state === 'right' && step.explain && tx(step.explain)}
        </MoveBar>
      }
    >
      <p className="lesson__text lesson__text--task">{tx(step.text)}</p>
    </Frame>
  );
}

// ---------- múltipla escolha ----------

export function ChoiceView({ step, mode, onDone }: ViewProps<ChoiceStep>) {
  const { t, tx } = useI18n();
  const { settings } = useSettings();
  const [tried, setTried] = useState<number[]>([]);
  const solved = tried.includes(step.answer);
  const over = solved || (mode === 'test' && tried.length > 0);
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
    >
      <p className="lesson__text">{tx(step.text)}</p>
      <div className="choices" role="group">
        {step.options.map((option, index) => {
          const state = !tried.includes(index) ? (over && index === step.answer ? 'right' : '') : index === step.answer ? 'right' : 'wrong';
          return (
            <button
              key={index}
              type="button"
              className={`choice${state ? ` choice--${state}` : ''}`}
              disabled={over || tried.includes(index)}
              onClick={() => setTried((list) => [...list, index])}
            >
              {tx(option)}
            </button>
          );
        })}
      </div>
      {!over && tried.length > 0 && <Feedback kind="wrong">{t('learn.tryAgain')}</Feedback>}
      {over && (
        <Feedback kind={solved ? 'right' : 'wrong'}>{step.explain ? tx(step.explain) : t(solved ? 'learn.correct' : 'learn.wrongChoice')}</Feedback>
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
    >
      <p className="lesson__text lesson__text--task">{tx(step.text)}</p>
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

  // Converter vantagem e jogar um plano: o motor acompanha a chance de vitória e avisa quando um lance custa caro.
  const watched = step.goal === 'convert' || step.goal === 'hold';
  /** chance de vitória da pessoa depois de cada lance dela; a chave é quantos lances a partida tinha */
  const chances = useRef(new Map<number, number>());
  const [drop, setDrop] = useState<{ ply: number; san: string; from: number; to: number } | null>(null);
  useEffect(() => {
    if (!watched) return;
    const controller = new AbortController();
    winOf(step.fen, controller.signal, 14).then((chance) => chance !== null && chances.current.set(0, chance), () => undefined);
    return () => controller.abort();
  }, [watched, step.fen]);
  const costly = drop && !slip && played.length - drop.ply <= 1 ? drop : null;
  const undoTo = slip ? slip[0] : costly ? costly.ply - 1 : null;

  const mine = Math.ceil(played.length / 2);
  const myTurn = state === 'playing' && chess.turn() === side && !chess.isGameOver();
  const sound = settings.sound;

  const fail = useCallback(() => {
    setState('failed');
    setFailures((n) => n + 1);
  }, []);

  // Depois de cada lance: o objetivo foi cumprido? Senão, o motor responde.
  useEffect(() => {
    if (state !== 'playing' || played.length === 0) return;
    const engineToMove = chess.turn() !== side;

    if (chess.isCheckmate()) return engineToMove ? setState('won') : fail();
    if (chess.isGameOver()) return step.goal === 'draw' || step.goal === 'hold' ? setState('won') : fail();

    if (!engineToMove) {
      // O motor acabou de responder.
      if (step.goal === 'promote' && promoted.current) {
        const survived = last?.[1] !== promoted.current;
        promoted.current = null;
        return survived ? setState('won') : fail();
      }
      if (mine >= limit) {
        if (step.goal !== 'draw' && !watched) return fail();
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
            if (watched) {
              const chance = line ? winOfLine(line) : 50;
              if (chance >= (step.goal === 'convert' ? CONVERTED : HELD)) setState('won');
              else fail();
              return;
            }
            const cp = line?.mate !== undefined ? (line.mate > 0 ? 10000 : -10000) : (line?.cp ?? 0);
            if (cp >= -200) setState('won');
            else fail();
          })
          .catch(() => setState('won'));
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
          if (watched && result.lines[0]) {
            const ply = played.length;
            const now = 100 - winOfLine(result.lines[0]);
            const before = chances.current.get(ply === 1 ? 0 : ply - 2);
            chances.current.set(ply, now);
            if (before !== undefined && isCostly(before, now)) setDrop({ ply, san: played[ply - 1], from: Math.round(before), to: Math.round(now) });
          }
          if (sound) playSound(move.san.includes('x') ? 'capture' : 'move');
          setPlayed((list) => [...list, move.san]);
        })
        .catch(() => undefined);
    }, 350);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [played]); // eslint-disable-line react-hooks/exhaustive-deps

  const move = (from: string, to: string, promo?: string) => {
    const test = new Chess(chess.fen());
    try {
      const made = test.move({ from, to, promotion: promo });
      if (made.promotion) promoted.current = made.to;
      if (sound) playSound(/[+#]/.test(made.san) ? 'check' : made.san.includes('x') ? 'capture' : 'move');
      setPlayed((list) => [...list, made.san]);
    } catch {
      setSyncKey((key) => key + 1);
    }
  };

  const restart = (moves: string[] = []) => {
    promoted.current = null;
    setDrop(null);
    setPlayed(moves);
    setState('playing');
    setSyncKey((key) => key + 1);
  };

  const dests = useMemo(() => destsOf(chess), [chess]);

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
          kind={state === 'won' ? 'right' : state === 'failed' || slip || costly ? 'wrong' : undefined}
          title={state !== 'won' && (state === 'failed' || slip || costly) ? t(state === 'failed' ? 'bar.notYet' : 'bar.careful') : undefined}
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
              {state === 'failed' && failures >= 2 && (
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
          {state === 'playing' && !slip && !costly && t(myTurn ? 'bar.yourTurn' : 'bar.wait')}
        </MoveBar>
      }
    >
      <p className="lesson__text lesson__text--task">{tx(step.text)}</p>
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

  const chrome = useContext(StepChrome);
  if (puzzles === null || puzzles === 'error') {
    return (
      <div className="play lesson">
        <section className="play__stage" />
        <aside className="panel lesson__panel">
          {chrome}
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
    >
      <p className="lesson__text lesson__text--task">{tx(step.text)}</p>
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
