import { DEFAULT_POSITION } from 'chess.js';
import { useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import type { Side } from '../chess/clock';
import { Board } from '../components/Board';
import { MoveBar } from '../components/MoveBar';
import { useI18n } from '../i18n';
import { logActivity } from '../progress/day';
import { getData, putData } from '../storage/data';
import { useSettings } from '../storage/settings';
import { recordAttempt } from '../train/history';
import { PuzzleBoard } from '../train/PuzzleBoard';
import { pickPuzzles, type Puzzle } from '../train/puzzles';

export interface RushBest {
  best: number;
  runs: number;
  at: number;
}

const LIVES = 3;
/** rating do problema número n da corrida: começa fácil e sobe a cada acerto */
const ratingAt = (n: number) => 420 + n * 45;

const clock = (ms: number) => {
  const seconds = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
};

/** Corrida de problemas: resolver o máximo possível contra o relógio. Três erros encerram. */
export default function PuzzleRushPage() {
  const { t, count } = useI18n();
  const { settings } = useSettings();
  const minutes = useParams().minutes === '5' ? 5 : 3;
  const key = `rush:${minutes}`;
  const [state, setState] = useState<'ready' | 'running' | 'over' | 'error'>('ready');
  const [puzzle, setPuzzle] = useState<Puzzle | null>(null);
  const [side, setSide] = useState<Side>('w');
  const [score, setScore] = useState(0);
  const [misses, setMisses] = useState(0);
  const [left, setLeft] = useState(minutes * 60_000);
  const [best, setBest] = useState<RushBest | null>(null);
  const [record, setRecord] = useState(false);
  const used = useRef(new Set<string>());
  const [missed, setMissed] = useState<Puzzle[]>([]);
  /** a corrida parou porque os problemas não carregaram */
  const [cut, setCut] = useState(false);
  const running = useRef(false);
  const lost = useRef(0);
  const deadline = useRef(0);
  const scoreRef = useRef(0);

  useEffect(() => {
    void getData<RushBest>('train', key).then((value) => setBest(value ?? null));
  }, [key]);

  // O problema seguinte entra na hora: a barra mostra por um instante como foi o anterior.
  const [flash, setFlash] = useState<'right' | 'wrong' | null>(null);
  useEffect(() => {
    if (!flash) return;
    const timer = window.setTimeout(() => setFlash(null), 1000);
    return () => window.clearTimeout(timer);
  }, [flash, puzzle]);

  const next = () => {
    const target = ratingAt(scoreRef.current);
    // Falhou no meio: o que já foi resolvido vale.
    const fail = () => {
      if (scoreRef.current === 0) {
        running.current = false;
        return setState('error');
      }
      setCut(true);
      end();
    };
    pickPuzzles({ rating: [target - 60, target + 60], count: 1, exclude: used.current }).then(
      ([found]) => {
        if (!found) return fail();
        used.current.add(found.id);
        setPuzzle(found);
      },
      fail,
    );
  };

  const start = () => {
    used.current = new Set();
    scoreRef.current = 0;
    lost.current = 0;
    running.current = true;
    setMissed([]);
    setCut(false);
    setScore(0);
    setMisses(0);
    setRecord(false);
    setLeft(minutes * 60_000);
    deadline.current = Date.now() + minutes * 60_000;
    setPuzzle(null);
    setState('running');
    next();
  };

  const end = () => {
    if (!running.current) return;
    running.current = false;
    setState('over');
    if (scoreRef.current > 0) void logActivity('puzzles', scoreRef.current);
    const result = scoreRef.current;
    void getData<RushBest>('train', key).then((old) => {
      const value: RushBest = { best: Math.max(old?.best ?? 0, result), runs: (old?.runs ?? 0) + 1, at: Date.now() };
      setRecord(result > (old?.best ?? 0) && result > 0);
      setBest(value);
      return putData('train', key, value);
    });
  };

  useEffect(() => {
    if (state !== 'running') return;
    const timer = window.setInterval(() => {
      const remaining = deadline.current - Date.now();
      setLeft(remaining);
      if (remaining <= 0) end();
    }, 200);
    return () => window.clearInterval(timer);
  }, [state]); // eslint-disable-line react-hooks/exhaustive-deps

  const miss = () => {
    setFlash('wrong');
    if (puzzle) {
      setMissed((list) => [...list, puzzle]);
      void recordAttempt(puzzle, false);
    }
    lost.current += 1;
    setMisses(lost.current);
    if (lost.current >= LIVES) end();
    else next();
  };

  return (
    <div className="play lesson">
      <section className="play__stage" data-puzzle={puzzle?.id}>
        <div className="play__board">
          {!puzzle || state === 'ready' ? <Board fen={DEFAULT_POSITION} orientation="w" turn="w" coordinates={settings.coordinates} /> : null}
          {puzzle && state !== 'ready' && (
            <PuzzleBoard
              key={puzzle.id}
              puzzle={puzzle}
              onStatus={(status, who) => {
                setSide(who);
                // Na corrida não há segunda chance: lance errado custa uma vida e vem o próximo.
                if (status === 'wrong' && state === 'running') miss();
              }}
              onDone={(result) => {
                if (state !== 'running' || !result.clean) return;
                setFlash('right');
                scoreRef.current += 1;
                setScore(scoreRef.current);
                next();
              }}
            />
          )}
        </div>
        {puzzle && state === 'running' && (
          <MoveBar side={side} kind={flash ?? undefined} title={flash ? undefined : t(`bar.you.${side}`)}>
            {t(flash === 'wrong' ? 'bar.lifeLost' : 'bar.best')}
          </MoveBar>
        )}
      </section>
      <aside className="panel lesson__panel">
        <header className="lesson__head">
          <Link className="backlink" to="/treinar">
            ‹ {t('nav.train')}
          </Link>
          <p className="lesson__title">{t('train.rushTitle', { n: minutes })}</p>
        </header>

        {state === 'ready' && (
          <>
            <p className="lesson__text">{t('train.rushIntro', { n: minutes })}</p>
            {best && <p className="lesson__turn">{t('train.rushBest', { n: best.best })}</p>}
            <div className="actions">
              <button type="button" className="btn btn--primary btn--large" onClick={start} autoFocus>
                {t('train.rushStart')}
              </button>
            </div>
          </>
        )}

        {state === 'running' && (
          <>
            <div className="rush">
              <p className="rush__clock" aria-label={t('train.rushTime')}>
                {clock(left)}
              </p>
              <p className="rush__score">
                <strong>{score}</strong> {count('train.rushSolved', score)}
              </p>
              <p className="rush__lives" aria-label={t('train.rushLives', { n: LIVES - misses })}>
                {Array.from({ length: LIVES }, (_, i) => (
                  <span key={i} className={i < misses ? 'rush__life rush__life--lost' : 'rush__life'} />
                ))}
              </p>
            </div>
          </>
        )}

        {state === 'over' && (
          <>
            <p className="scorecard scorecard--pass">
              <span className="scorecard__number">{score}</span>
              <span>
                {count('train.rushOver', score)} {record && t('train.rushRecord')}
              </span>
            </p>
            {best && !record && <p className="lesson__turn">{t('train.rushBest', { n: best.best })}</p>}
            {cut && <p className="feedback feedback--wrong">{t('train.rushCut')}</p>}
            {missed.length > 0 && (
              <>
                <p className="lesson__text">{count('train.rushMissed', missed.length)}</p>
                <div className="actions">
                  <Link className="btn" to="/treinar/problemas?modo=revisao" state={{ retry: missed }}>
                    {t('train.rushRetry')}
                  </Link>
                </div>
              </>
            )}
            <div className="actions">
              <button type="button" className="btn btn--primary btn--large" onClick={start} autoFocus>
                {t('train.rushAgain')}
              </button>
              <Link className="btn" to="/treinar">
                {t('train.backToTrain')}
              </Link>
            </div>
          </>
        )}

        {state === 'error' && <p className="feedback feedback--wrong">{t('train.loadError')}</p>}
      </aside>
    </div>
  );
}
