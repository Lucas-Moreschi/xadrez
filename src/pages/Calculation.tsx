import { useEffect, useMemo, useState } from 'react';
import { Chess } from 'chess.js';
import { Link } from 'react-router-dom';
import { Board, type BoardShape, type MoveVerdict } from '../components/Board';
import type { Side } from '../chess/clock';
import { ChallengePicker, SolutionStepper } from '../components/ChallengePicker';
import { MoveBar } from '../components/MoveBar';
import { useI18n } from '../i18n';
import { logActivity } from '../progress/day';
import { getData, putData } from '../storage/data';
import { useProfile } from '../storage/profile';
import { useSettings } from '../storage/settings';
import { SHIFT, useChallenge } from '../train/challenge';
import { pickPuzzles, type Puzzle } from '../train/puzzles';

interface Task {
  puzzle: Puzzle;
  /** posição mostrada (depois do lance que arma o problema) */
  fen: string;
  side: Side;
  /** lances a imaginar, em SAN, numerados */
  shown: string;
  /** o lance pedido, em UCI e SAN */
  answer: string;
  answerSan: string;
  /** posição real no momento da pergunta */
  finalFen: string;
  /** todas as posições, da mostrada até depois do lance pedido */
  fens: string[];
}

function toTask(puzzle: Puzzle): Task | null {
  const chess = new Chess(puzzle.fen);
  const play = (uci: string) => chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
  try {
    play(puzzle.moves[0]);
    const fen = chess.fen();
    const side = chess.turn() as Side;
    const line = puzzle.moves.slice(1);
    if (line.length < 3 || line.length % 2 === 0) return null;
    const fens = [fen];
    const parts: string[] = [];
    let number = Number(fen.split(' ')[5]);
    for (const uci of line.slice(0, -1)) {
      const white = chess.turn() === 'w';
      const move = play(uci);
      fens.push(chess.fen());
      parts.push(white ? `${number}. ${move.san}` : parts.length === 0 ? `${number}... ${move.san}` : move.san);
      if (!white) number += 1;
    }
    const finalFen = chess.fen();
    const last = play(line[line.length - 1]);
    fens.push(chess.fen());
    return { puzzle, fen, side, shown: parts.join(' '), answer: line[line.length - 1].slice(0, 4), answerSan: last.san, finalFen, fens };
  } catch {
    return null;
  }
}

/** Cálculo: a posição fica parada, você imagina os lances e aponta o lance final. */
export default function CalculationPage() {
  const { t, san } = useI18n();
  const { settings } = useSettings();
  const profile = useProfile();
  const [tasks, setTasks] = useState<Task[]>([]);
  const [index, setIndex] = useState(0);
  const [from, setFrom] = useState<string | null>(null);
  const [state, setState] = useState<'asking' | 'right' | 'wrong'>('asking');
  const [verdict, setVerdict] = useState<MoveVerdict | null>(null);
  const [streak, setStreak] = useState(0);
  const [best, setBest] = useState(0);
  const [batch, setBatch] = useState(0);
  const [challenge, setChallenge] = useChallenge();
  /** depois de responder: qual posição da linha está no tabuleiro */
  const [view, setView] = useState<number | null>(null);

  useEffect(() => {
    void getData<number>('train', 'calc').then((saved) => setBest(saved ?? 0));
  }, []);

  const rating = Math.max(400, profile.puzzle.r + SHIFT[challenge]);
  useEffect(() => {
    let alive = true;
    void pickPuzzles({ rating: [Math.max(400, rating - 350), rating + 50], themes: ['long', 'veryLong', 'mateIn2', 'mateIn3'], count: 30 }).then((list) => {
      if (!alive) return;
      setTasks(list.map(toTask).filter((task): task is Task => task !== null).sort(() => Math.random() - 0.5));
      setIndex(0);
    });
    return () => {
      alive = false;
    };
  }, [batch, challenge]); // eslint-disable-line react-hooks/exhaustive-deps

  const task = tasks[index];
  const marks = useMemo(() => (from ? new Map([[from, 'pick']]) : undefined), [from]);
  if (!task) return <div className="page">{t('train.loading')}</div>;

  const select = (square: string) => {
    if (state !== 'asking') return;
    if (!from) return setFrom(square);
    if (square === from) return setFrom(null);
    const right = from + square === task.answer;
    setFrom(null);
    setVerdict({ at: square, ok: right });
    setState(right ? 'right' : 'wrong');
    const next = right ? streak + 1 : 0;
    setStreak(next);
    if (next > best) {
      setBest(next);
      void putData('train', 'calc', next);
    }
    void logActivity('drills');
  };

  const next = () => {
    setVerdict(null);
    setView(null);
    setFrom(null);
    setState('asking');
    if (index + 1 >= tasks.length) setBatch((n) => n + 1);
    else setIndex((n) => n + 1);
  };

  const lastBefore = task.fens.length - 2;
  const at = view ?? lastBefore;
  const shapes: BoardShape[] = state === 'asking' || at !== lastBefore ? [] : [{ at: task.answer, brush: 'green' }];

  return (
    <div className="play lesson">
      <section className="play__stage">
        <div className="play__board">
          <Board key={task.puzzle.id} intro={task.side} verdict={at === lastBefore ? verdict : null} fen={state === 'asking' ? task.fen : task.fens[at]} orientation={task.side} turn={task.side} coordinates={settings.coordinates} marks={marks} shapes={shapes} onSelect={select} />
        </div>
        <MoveBar
          task={
            state === 'asking' ? (
              <>
                {t('calc.imagine')} <strong>{san(task.shown)}</strong>
              </>
            ) : undefined
          }
          side={task.side}
          kind={state === 'asking' ? undefined : state}
          actions={
            state === 'asking' ? (
              <button type="button" className="btn" onClick={next}>
                {t('train.skip')}
              </button>
            ) : (
              <button type="button" className="btn btn--primary btn--large" onClick={next}>
                {t('learn.continue')}
              </button>
            )
          }
        >
          {state === 'asking' ? t(from ? 'calc.pickTo' : 'calc.pickFrom', { side: t(`side.${task.side}`) }) : t(`calc.${state}`, { move: san(task.answerSan) })}
        </MoveBar>
      </section>
      <aside className="panel lesson__panel">
        <header className="lesson__head">
          <Link className="backlink" to="/treinar">
            ‹ {t('nav.train')}
          </Link>
          <p className="lesson__title">{t('calc.title')}</p>
          <p className="lesson__progress">{t('calc.streak', { n: streak, best })}</p>
        </header>
        <p className="lesson__text">{t('calc.imagine')}</p>
        <p className="vision__line">{san(task.shown)}</p>
        {state !== 'asking' && <SolutionStepper at={at} total={task.fens.length - 1} onChange={setView} />}
        <p className="fineprint">{t('calc.help')}</p>
        {state === 'asking' && <ChallengePicker value={challenge} onChange={(value) => (setFrom(null), setChallenge(value))} />}
      </aside>
    </div>
  );
}
