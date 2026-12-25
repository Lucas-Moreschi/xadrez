import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Board, type BoardShape, type MoveVerdict } from '../components/Board';
import { ChallengePicker, SolutionStepper } from '../components/ChallengePicker';
import { LoadError } from '../components/LoadError';
import { Loading } from '../components/Loading';
import { Painel } from '../components/Painel';
import { MoveBar } from '../components/MoveBar';
import { WhyButton, WhyText } from '../components/Why';
import { useI18n } from '../i18n';
import { logActivity } from '../progress/day';
import { getData, putData, updateData } from '../storage/data';
import { useProfile } from '../storage/profile';
import { useSettings } from '../storage/settings';
import { SHIFT, useChallenge } from '../train/challenge';
import { pointed, toTask, type CalcTask } from '../train/calculation';
import { loadHistory } from '../train/history';
import { pickPuzzles } from '../train/puzzles';
import { useRefutation } from '../train/why';

/** Os últimos problemas usados aqui, para não repetir. */
const SEEN = 'calcseen';

/** Cálculo: a posição fica parada, você imagina os lances e aponta o lance final. */
export default function CalculationPage() {
  const i18n = useI18n();
  const { t, san } = i18n;
  const { settings } = useSettings();
  const profile = useProfile();
  const [tasks, setTasks] = useState<CalcTask[]>([]);
  const [index, setIndex] = useState(0);
  const [from, setFrom] = useState<string | null>(null);
  const [state, setState] = useState<'asking' | 'right' | 'wrong'>('asking');
  /** o lance apontado não existe na posição a que os lances levam */
  const [impossible, setImpossible] = useState(false);
  const [failed, setFailed] = useState(false);
  const why = useRefutation(i18n);
  const [verdict, setVerdict] = useState<MoveVerdict | null>(null);
  const [streak, setStreak] = useState(0);
  const answered = useRef(0);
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
    setFailed(false);
    setTasks([]);
    (async () => {
      // Nada que a pessoa já tenha visto em Problemas ou aqui.
      const seen = new Set([...(await loadHistory()).keys(), ...((await getData<string[]>('train', SEEN)) ?? [])]);
      const list = await pickPuzzles({ rating: [Math.max(400, rating - 350), rating + 50], themes: ['long', 'veryLong', 'mateIn2', 'mateIn3'], count: 30, exclude: seen });
      if (!alive) return;
      const found = list.map(toTask).filter((task) => task !== null).sort(() => Math.random() - 0.5);
      setTasks(found);
      setFailed(found.length === 0);
      setIndex(0);
    })().catch(() => alive && setFailed(true));
    return () => {
      alive = false;
    };
  }, [batch, challenge]); // eslint-disable-line react-hooks/exhaustive-deps

  const task = tasks[index];
  const marks = useMemo(() => (from ? new Map([[from, 'pick']]) : undefined), [from]);
  if (failed) {
    return (
      <div className="page page--narrow">
        <h1 className="page__title">{t('calc.title')}</h1>
        <LoadError onRetry={() => setBatch((n) => n + 1)} />
      </div>
    );
  }
  if (!task) return <Loading />;

  const select = (square: string) => {
    if (state !== 'asking') return;
    if (!from) return setFrom(square);
    if (square === from) return setFrom(null);
    const move = pointed(task, from, square);
    const right = move?.right ?? false;
    setFrom(null);
    setImpossible(!move);
    setState(right ? 'right' : 'wrong');
    // O ✗ de um lance que existe vem com a demonstração, que mostra por que ele falha.
    if (move && !right) why.show(task.finalFen, move.uci);
    else setVerdict({ at: square, ok: right });
    const next = right ? streak + 1 : 0;
    setStreak(next);
    if (next > best) {
      setBest(next);
      void putData('train', 'calc', next);
    }
    void updateData<string[]>('train', SEEN, [], (old) => [...old, task.puzzle.id].slice(-300));
    // Um treino rápido são quatro posições, uns três minutos.
    answered.current += 1;
    if (answered.current % 4 === 0) void logActivity('drills');
  };

  const next = () => {
    setVerdict(null);
    setImpossible(false);
    why.clear();
    setView(null);
    setFrom(null);
    setState('asking');
    if (index + 1 >= tasks.length) setBatch((n) => n + 1);
    else setIndex((n) => n + 1);
  };

  const lastBefore = task.fens.length - 2;
  const at = view ?? lastBefore;
  const shapes: BoardShape[] = state === 'asking' || at !== lastBefore || why.demo ? [] : [{ at: task.answer.slice(0, 4), brush: 'green' }];

  return (
    <div className="play lesson">
      <section className="play__stage">
        <div className="play__board">
          <Board key={task.puzzle.id} intro={task.side} verdict={why.demo ? why.demo.verdict : at === lastBefore ? verdict : null} lastMove={why.demo?.last} fen={state === 'asking' ? task.fen : (why.demo?.fen ?? task.fens[at])} orientation={task.side} turn={task.side} coordinates={settings.coordinates} marks={marks} shapes={shapes} onSelect={select} />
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
              <>
                <button type="button" className="btn btn--primary btn--large" onClick={next}>
                  {t('learn.continue')}
                </button>
                <WhyButton why={why} over />
              </>
            )
          }
        >
          {state === 'asking' ? t(from ? 'calc.pickTo' : 'calc.pickFrom', { side: t(`side.${task.side}`) }) : t(`calc.${state}`, { move: san(task.answerSan) })}
          {state === 'wrong' && ' '}
          {state === 'wrong' && (impossible ? t('calc.impossible') : why.thinking || why.text(true) ? <WhyText why={why} over /> : null)}
        </MoveBar>
      </section>
      <Painel
        extra={state !== 'asking' && <SolutionStepper at={at} total={task.fens.length - 1} onChange={setView} />}
        head={
            <header className="lesson__head">
              <Link className="backlink" to="/treinar">
                ‹ {t('nav.train')}
              </Link>
              <h1 className="lesson__title">{t('calc.title')}</h1>
              <p className="lesson__progress">{t('calc.streak', { n: streak, best })}</p>
            </header>
        }
      >
        <p className="lesson__text">{t('calc.imagine')}</p>
        <p className="vision__line">{san(task.shown)}</p>
        <p className="fineprint">{t('calc.help')}</p>
        {state === 'asking' && <ChallengePicker value={challenge} onChange={(value) => (setFrom(null), setChallenge(value))} />}
      </Painel>
    </div>
  );
}
