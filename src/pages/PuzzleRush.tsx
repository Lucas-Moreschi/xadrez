import { Chess, DEFAULT_POSITION } from 'chess.js';
import { useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import type { Side } from '../chess/clock';
import { Board, type BoardShape } from '../components/Board';
import { LoadError } from '../components/LoadError';
import { Painel } from '../components/Painel';
import { MoveBar } from '../components/MoveBar';
import { WhyButton, WhyText } from '../components/Why';
import { uciToMove } from '../chess/game';
import { useI18n } from '../i18n';
import { logActivity } from '../progress/day';
import { getData, updateData } from '../storage/data';
import { useSettings } from '../storage/settings';
import { recordAttempt } from '../train/history';
import { PuzzleBoard } from '../train/PuzzleBoard';
import { pickPuzzles, type Puzzle } from '../train/puzzles';
import { useRefutation } from '../train/why';
import '../styles/treinos.css';

export interface RushBest {
  best: number;
  runs: number;
  at: number;
}

const LIVES = 3;
export const RUSH_MINUTES = [3, 5];

/** Um problema errado na corrida, com o lance tentado, para rever no fim. */
interface Miss {
  puzzle: Puzzle;
  /** posição em que o lance foi feito */
  fen: string;
  uci: string;
}

/** O que ainda havia a jogar, do lance errado até o fim da solução. */
function solutionOf({ puzzle, fen }: Miss): { sans: string[]; first: string } {
  const chess = new Chess(puzzle.fen);
  let at = 0;
  while (at < puzzle.moves.length && chess.fen() !== fen) chess.move(uciToMove(puzzle.moves[at++]));
  const first = puzzle.moves[at] ?? '';
  return { first, sans: puzzle.moves.slice(at).map((uci) => chess.move(uciToMove(uci)).san) };
}
/** rating do problema número n da corrida: começa fácil e sobe a cada acerto */
const ratingAt = (n: number) => 420 + n * 45;

const clock = (ms: number) => {
  const seconds = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
};

/** Corrida de problemas: resolver o máximo possível contra o relógio. Três erros encerram. */
export default function PuzzleRushPage() {
  const i18n = useI18n();
  const { t, count, san } = i18n;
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
  const [missed, setMissed] = useState<Miss[]>([]);
  /** depois da corrida: qual dos errados está no tabuleiro */
  const [look, setLook] = useState<number | null>(null);
  const why = useRefutation(i18n);
  /** a corrida parou porque os problemas não carregaram */
  const [cut, setCut] = useState(false);
  const running = useRef(false);
  const lost = useRef(0);
  const deadline = useRef(0);
  const scoreRef = useRef(0);

  useEffect(() => {
    setBest(null);
    setState('ready');
    setLeft(minutes * 60_000);
    void getData<RushBest>('train', key).then((value) => setBest(value ?? null));
    // Sair no meio também guarda o que foi feito.
    return () => {
      if (running.current) void keep();
    };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps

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
    setLook(null);
    why.clear();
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

  /** Guarda a corrida, uma vez só. */
  const keep = async () => {
    running.current = false;
    const result = scoreRef.current;
    if (result === 0 && lost.current === 0) return;
    if (result > 0) void logActivity('puzzles', result);
    let before = 0;
    const value = await updateData<RushBest>('train', key, { best: 0, runs: 0, at: 0 }, (old) => {
      before = old.best;
      return { best: Math.max(old.best, result), runs: old.runs + 1, at: Date.now() };
    });
    setRecord(result > before);
    setBest(value);
  };

  const end = () => {
    if (!running.current) return;
    setState('over');
    void keep().catch(() => undefined);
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

  const miss = (fen: string, uci: string) => {
    setFlash('wrong');
    if (puzzle) {
      setMissed((list) => [...list, { puzzle, fen, uci }]);
      // Contra o relógio o resultado não mede o tema: vai sem o rating da pessoa.
      void recordAttempt(puzzle, false);
    }
    lost.current += 1;
    setMisses(lost.current);
    if (lost.current >= LIVES) end();
    else next();
  };

  const seen = state === 'over' && look !== null ? missed[look] : undefined;
  const solution = seen && solutionOf(seen);
  const open = (index: number) => {
    setLook(index);
    why.show(missed[index].fen, missed[index].uci);
  };
  const shapes: BoardShape[] = solution && !why.demo ? [{ at: solution.first.slice(0, 4), brush: 'green' }] : [];

  return (
    <div className="play lesson">
      <section className="play__stage" data-puzzle={puzzle?.id}>
        <div className="play__board">
          {seen && (
            <Board
              fen={why.demo?.fen ?? seen.fen}
              orientation={seen.fen.split(' ')[1] as Side}
              turn={(why.demo?.fen ?? seen.fen).split(' ')[1] as Side}
              lastMove={why.demo?.last}
              verdict={why.demo?.verdict}
              shapes={shapes}
              coordinates={settings.coordinates}
            />
          )}
          {seen ? null : !puzzle || state === 'ready' ? <Board fen={DEFAULT_POSITION} orientation="w" turn="w" coordinates={settings.coordinates} /> : null}
          {puzzle && !seen && state !== 'ready' && (
            <PuzzleBoard
              key={puzzle.id}
              puzzle={puzzle}
              hurry
              onStatus={(_, who) => setSide(who)}
              // Na corrida não há segunda chance: lance errado custa uma vida e vem o próximo.
              onWrong={(fen, uci) => state === 'running' && miss(fen, uci)}
              onDone={(result) => {
                if (state !== 'running' || !result.clean) return;
                setFlash('right');
                void recordAttempt(puzzle, true);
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
        {seen && solution && (
          <MoveBar side={seen.fen.split(' ')[1] as Side} kind="info" title={t('train.rushWas', { moves: san(solution.sans.join(' ')) })} actions={
              <>
                <button type="button" className="btn" onClick={() => setLook(null)}>
                  {t('train.rushBack')}
                </button>
                <WhyButton why={why} over />
              </>
            }>
            <WhyText why={why} over />
          </MoveBar>
        )}
      </section>
      <Painel
        main={state !== 'running' && !seen}
        options={state !== 'running'}
        head={
            <header className="lesson__head">
              <Link className="backlink" to="/treinar">
                ‹ {t('nav.train')}
              </Link>
              <h1 className="lesson__title">{t('title.rush')}</h1>
            {state === 'running' && (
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
            )}
            </header>
        }
      >
        {state !== 'running' && (
          <nav className="segmented segmented--links" aria-label={t('train.rushLength')}>
            {RUSH_MINUTES.map((n) => (
              <Link key={n} className="segmented__option" to={`/treinar/corrida/${n}`} aria-current={n === minutes ? 'page' : undefined} replace>
                <span>{t('home.minutes', { n })}</span>
              </Link>
            ))}
          </nav>
        )}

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
                  {missed.map((item, index) => (
                    <button key={item.puzzle.id} type="button" className="btn" aria-pressed={look === index} onClick={() => open(index)}>
                      {t('train.rushSee', { n: index + 1 })}
                    </button>
                  ))}
                </div>
                <div className="actions">
                  <Link className="btn" to="/treinar/problemas?modo=revisao" state={{ retry: missed.map((item) => item.puzzle) }}>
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

        {state === 'error' && <LoadError onRetry={start} />}
      </Painel>
    </div>
  );
}
