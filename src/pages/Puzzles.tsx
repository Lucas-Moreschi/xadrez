import { useCallback, useEffect, useRef, useState } from 'react';
import { Chess } from 'chess.js';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import type { Side } from '../chess/clock';
import { uciToMove } from '../chess/game';
import { ChallengePicker, SolutionStepper } from '../components/ChallengePicker';
import { LoadError } from '../components/LoadError';
import { Coach, CoachContext, useCoach } from '../components/Coach';
import { Painel } from '../components/Painel';
import { MoveBar } from '../components/MoveBar';
import { WhyButton, WhyText } from '../components/Why';
import { useI18n } from '../i18n';
import { logActivity } from '../progress/day';
import { loadProfile, updateProfile, useProfile } from '../storage/profile';
import { SHIFT, useChallenge } from '../train/challenge';
import { loadDrills } from '../train/drills';
import { dueFailed, loadHistory, recordAttempt, usePuzzleHistory, waitingFailed } from '../train/history';
import { PuzzleBoard, type PuzzleStatus } from '../train/PuzzleBoard';
import { findPuzzle, nearestBand, pickPuzzles, type Puzzle } from '../train/puzzles';
import { nextRating } from '../train/rating';
import { findTheme } from '../train/themes';
import { useRefutation } from '../train/why';
import '../styles/treinos.css';

type Mode = 'rated' | 'review';
interface Outcome {
  clean: boolean;
  solved: boolean;
}

/** Uma em cada tantas posições não tem golpe: a pessoa precisa saber que isso existe. */
const QUIET_EVERY = 8;
const QUIET_FROM = 1000;

interface Item {
  puzzle: Puzzle;
  /** posição sem golpe: todos os lances bons. Não vale rating nem volta na revisão */
  accept?: string[];
}

/** Escolhe o próximo problema: perto do rating do jogador (modo normal) ou o próximo errado da fila (revisão). */
async function nextPuzzle(mode: Mode, themeId: string | null, skip: ReadonlySet<string>, shift: number, retry: readonly Puzzle[]): Promise<Item | null> {
  const item = (puzzle: Puzzle | undefined): Item | null => (puzzle ? { puzzle } : null);
  if (retry.length > 0) return item(retry.find((puzzle) => !skip.has(puzzle.id)));
  const history = await loadHistory();
  if (mode === 'review') {
    for (const [id, record] of dueFailed(history)) {
      if (skip.has(id)) continue;
      const puzzle = await findPuzzle(id, record.rating);
      if (puzzle) return { puzzle };
    }
    return null;
  }
  const r = Math.max(400, (await loadProfile()).puzzle.r + shift);
  if (!themeId && r >= QUIET_FROM && skip.size % QUIET_EVERY === QUIET_EVERY - 2) {
    const quiet = (await loadDrills().catch(() => null))?.quiet.filter((drill) => !skip.has(drill.fen)) ?? [];
    const drill = quiet[Math.floor(Math.random() * quiet.length)];
    if (drill) return { puzzle: { id: drill.fen, fen: drill.fen, moves: [drill.setup, drill.good[0]], rating: drill.rating, themes: [] }, accept: drill.good };
  }
  const seen = new Set([...history.keys(), ...skip]);
  const [puzzle] = await pickPuzzles({ rating: [r - 120, r + 120], themes: themeId ? [themeId] : undefined, count: 1, exclude: seen });
  if (puzzle) return { puzzle };
  // Acabaram os inéditos nessa faixa: vale repetir.
  const [again] = await pickPuzzles({ rating: [r - 200, r + 200], themes: themeId ? [themeId] : undefined, count: 1, exclude: skip });
  if (again || !themeId) return item(again);
  // O tema não existe nessa faixa: os mais próximos que houver.
  const band = await nearestBand(themeId, r);
  if (band === null) return null;
  const [far] = await pickPuzzles({ rating: [band, band + 200], themes: [themeId], count: 1, exclude: skip });
  return item(far);
}

/** Resolver problemas: valendo rating (misturados ou de um tema) ou revisando os que errou. */
export default function PuzzlesPage() {
  const i18n = useI18n();
  const { t, tx, count } = i18n;
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const mode: Mode = params.get('modo') === 'revisao' ? 'review' : 'rated';
  const themeId = params.get('tema');
  const theme = themeId ? findTheme(themeId) : undefined;
  const profile = useProfile();
  // Vindo de uma corrida: os problemas que a pessoa acabou de errar.
  const [retry] = useState((useLocation().state as { retry?: Puzzle[] } | null)?.retry ?? []);
  const [challenge, setChallenge] = useChallenge();
  const shift = useRef(SHIFT[challenge]);

  const [item, setItem] = useState<Item | null>(null);
  const puzzle = item?.puzzle ?? null;
  const quiet = item?.accept !== undefined;
  /** quantas vezes este problema foi recomeçado */
  const [redo, setRedo] = useState(0);
  const [state, setState] = useState<'loading' | 'solving' | 'done' | 'empty' | 'error'>('loading');
  const [status, setStatus] = useState<PuzzleStatus>('playing');
  const [side, setSide] = useState<Side>('w');
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  /** quanto o rating andou com este problema */
  const [delta, setDelta] = useState<number | null>(null);
  const [reveal, setReveal] = useState(0);
  const [hint, setHint] = useState(0);
  const [view, setView] = useState<number | null>(null);
  const [tally, setTally] = useState({ solved: 0, total: 0 });
  const done = useRef(new Set<string>());
  /** este problema já foi para o histórico: vale o primeiro resultado */
  const settled = useRef(false);
  const why = useRefutation(i18n);
  const { clear } = why;
  const { setSlot, value: coach } = useCoach();

  const load = useCallback(() => {
    setState('loading');
    setOutcome(null);
    setReveal(0);
    setHint(0);
    setStatus('playing');
    setView(null);
    setDelta(null);
    settled.current = false;
    setRedo(0);
    clear();
    nextPuzzle(mode, themeId, done.current, shift.current, mode === 'review' ? retry : []).then(
      (next) => {
        setItem(next);
        setState(next ? 'solving' : 'empty');
      },
      () => setState('error'),
    );
  }, [mode, themeId, retry, clear]);

  useEffect(() => {
    done.current = new Set();
    setTally({ solved: 0, total: 0 });
    load();
  }, [load]);

  /** Guarda o resultado na hora do primeiro erro (ou do acerto): sair no meio não apaga um erro. */
  const settle = async (clean: boolean) => {
    if (!puzzle || settled.current) return;
    settled.current = true;
    done.current.add(puzzle.id);
    setTally((value) => ({ solved: value.solved + (clean ? 1 : 0), total: value.total + 1 }));
    if (quiet) return;
    const firstTime = !(await loadHistory()).has(puzzle.id);
    const before = (await loadProfile()).puzzle;
    // O rating só anda na primeira vez que o jogador vê o problema.
    const rated = mode === 'rated' && firstTime;
    await recordAttempt(puzzle, clean, rated ? before.r : undefined);
    if (!rated) return;
    setDelta(nextRating(before, puzzle.rating, clean ? 1 : 0).delta);
    await updateProfile((latest) => ({ puzzle: nextRating(latest.puzzle, puzzle.rating, clean ? 1 : 0).rating }));
  };

  /** Só para treinar de novo: o resultado que vale é o da primeira vez. */
  const again = () => {
    clear();
    setOutcome(null);
    setReveal(0);
    setHint(0);
    setStatus('playing');
    setView(null);
    setDelta(null);
    setRedo((n) => n + 1);
    setState('solving');
  };

  const finish = (result: { solved: boolean; clean: boolean }) => {
    void settle(result.clean);
    if (redo === 0) void logActivity(mode === 'review' ? 'redone' : 'puzzles');
    setOutcome(result);
    setState('done');
  };

  const help = (change: (update: (n: number) => number) => void) => {
    why.stop();
    void settle(false);
    change((n) => n + 1);
  };

  // Pular e trocar a dificuldade não custam nada enquanto a pessoa não errou nem pediu ajuda.
  const untouched = state === 'solving' && status === 'playing' && hint === 0 && reveal === 0;
  const skip = () => {
    if (puzzle) done.current.add(puzzle.id);
    load();
  };

  const analyse = () => {
    if (!puzzle) return;
    const chess = new Chess(puzzle.fen);
    const first = chess.move(uciToMove(puzzle.moves[0])).san;
    navigate('/analise', { state: { startFen: puzzle.fen, moves: [first], side: puzzle.fen.split(' ')[1] === 'w' ? 'b' : 'w' } });
  };

  const history = usePuzzleHistory();
  const due = dueFailed(history.records).length;
  const waiting = waitingFailed(history.records);
  const title = mode === 'review' ? t('train.review') : theme ? tx(theme.name) : t('train.puzzles');

  return (
    <div className="play lesson">
      <section className="play__stage" data-puzzle={puzzle?.id}>
        <div className="play__board">
          {puzzle && (state === 'solving' || state === 'done') && (
            <PuzzleBoard
              key={`${puzzle.id}-${redo}`}
              puzzle={puzzle}
              reveal={reveal}
              hint={hint}
              view={view ?? undefined}
              onStatus={(value, who) => (setStatus(value), setSide(who))}
              onDone={finish}
              onWrong={(fen, uci) => {
                void settle(false);
                why.show(fen, uci);
              }}
              demo={why.demo}
              accept={item?.accept}
            />
          )}
        </div>
        {(state === 'solving' || state === 'done') && (
          <CoachContext.Provider value={coach}>
            <MoveBar
              task={state === 'solving' ? t('train.look') : undefined}
              side={side}
              kind={state === 'done' && outcome ? (outcome.clean ? 'right' : 'info') : status === 'wrong' ? 'wrong' : status === 'next' ? 'right' : undefined}
              title={
                state === 'done' && outcome ? (
                  <>
                    {t(redo > 0 && outcome.solved ? 'bar.right' : outcome.clean ? 'train.solvedClean' : outcome.solved ? 'train.solvedLate' : 'train.shown')}
                    {delta !== null && (
                      <span className={`delta delta--${delta >= 0 ? 'up' : 'down'}`}>
                        {' '}
                        {delta >= 0 ? '+' : '−'}
                        {Math.abs(delta)}
                      </span>
                    )}
                  </>
                ) : undefined
              }
              actions={
                state === 'done' ? (
                  <>
                    <button type="button" className="btn" onClick={again}>
                      {t('train.redo')}
                    </button>
                    <button type="button" className="btn" onClick={analyse}>
                      {t('train.analyse')}
                    </button>
                    <button type="button" className="btn btn--primary btn--large" onClick={load}>
                      {t('learn.nextPuzzle')}
                    </button>
                  </>
                ) : (
                  <>
                    <WhyButton why={why} />
                    <button type="button" className="btn" onClick={() => help(setHint)}>
                      {t('learn.hint')}
                    </button>
                    <button type="button" className="btn" onClick={() => help(setReveal)}>
                      {t('learn.showAnswer')}
                    </button>
                    {untouched && (
                      <button type="button" className="btn" onClick={skip}>
                        {t('train.skip')}
                      </button>
                    )}
                  </>
                )
              }
            >
              {state === 'solving' && (status === 'wrong' ? <WhyText why={why} /> : t(status === 'next' ? 'bar.next' : 'bar.best'))}
              {state === 'done' && quiet && t('train.quiet')}
              {state === 'done' && outcome && !outcome.clean && !quiet && (
                <>
                  {why.text(true) && `${why.text(true)} `}
                  {t('train.willReturn')}
                </>
              )}
            </MoveBar>
          </CoachContext.Provider>
        )}
      </section>
      <Painel
        main={state === 'error' || state === 'empty'}
        extra={state === 'done' && puzzle && <SolutionStepper at={view ?? puzzle.moves.length} total={puzzle.moves.length} onChange={setView} />}
        head={
            <header className="lesson__head">
              <Link className="backlink" to="/treinar">
                ‹ {t('nav.train')}
              </Link>
              <h1 className="lesson__title">{title}</h1>
              <p className="lesson__progress">
                {mode === 'rated' ? t('train.yourRating', { n: profile.puzzle.r }) : t('train.reviewNote')}
                {tally.total > 0 && <span>{t('train.tally', tally)}</span>}
              </p>
            </header>
        }
      >
        {!themeId && retry.length === 0 && (
          <nav className="segmented segmented--links" aria-label={t('train.puzzles')}>
            <Link className="segmented__option" to="/treinar/problemas" aria-current={mode === 'rated' ? 'page' : undefined} replace>
              <span>{t('train.tab.new')}</span>
            </Link>
            <Link className="segmented__option" to="/treinar/problemas?modo=revisao" aria-current={mode === 'review' ? 'page' : undefined} replace>
              <span>{t('train.tab.redo', { n: due })}</span>
            </Link>
          </nav>
        )}
        {(state === 'solving' || state === 'done') && (
          <Coach setSlot={setSlot} bar>
            <p className="lesson__text">{t('train.look')}</p>
          </Coach>
        )}
        {theme && state === 'solving' && <p className="fineprint">{tx(theme.about)}</p>}
        {state === 'loading' && <p className="lesson__turn">{t('train.loading')}</p>}
        {state === 'error' && <LoadError onRetry={load} />}
        {state === 'empty' && (
          <>
            <p className="lesson__text">{t(mode === 'review' ? 'train.reviewEmpty' : 'train.noPuzzles')}</p>
            <div className="actions">
              <Link className="btn btn--primary btn--large" to={mode === 'review' ? '/treinar/problemas' : '/treinar'}>
                {t(mode === 'review' ? 'train.solveNew' : 'train.backToTrain')}
              </Link>
            </div>
            {mode === 'review' && waiting > 0 && <p className="fineprint">{count('train.reviewWaiting', waiting)}</p>}
          </>
        )}

        {state === 'solving' && <p className="fineprint">{t(mode === 'review' ? 'train.reviewHelp' : 'train.rule')}</p>}
        {theme && puzzle && mode === 'rated' && puzzle.rating > profile.puzzle.r + shift.current + 300 && <p className="fineprint">{t('train.themeFar', { n: puzzle.rating })}</p>}
        {mode === 'rated' && (
          <ChallengePicker
            value={challenge}
            onChange={(value) => {
              setChallenge(value);
              shift.current = SHIFT[value];
              if (untouched) skip();
            }}
          />
        )}

        {state === 'done' && outcome && puzzle && (
          <>
            {!quiet && <p className="fineprint">{t('train.puzzleRating', { n: puzzle.rating })}</p>}
            <p className="chips">
              {puzzle.themes
                .map((id) => findTheme(id))
                .filter((item) => item !== undefined)
                .slice(0, 5)
                .map((item) => (
                  <span key={item.id} className="tag tag--book" title={tx(item.about)}>
                    {tx(item.name)}
                  </span>
                ))}
            </p>
            {tally.total > 0 && tally.total % 10 === 0 && <p className="fineprint">{count('train.sessionCount', tally.total)}</p>}
          </>
        )}
      </Painel>
    </div>
  );
}
