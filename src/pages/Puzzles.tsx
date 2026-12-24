import { useCallback, useEffect, useRef, useState } from 'react';
import { Chess } from 'chess.js';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import type { Side } from '../chess/clock';
import { uciToMove } from '../chess/game';
import { ChallengePicker, SolutionStepper } from '../components/ChallengePicker';
import { MoveBar } from '../components/MoveBar';
import { useI18n } from '../i18n';
import { logActivity } from '../progress/day';
import { loadProfile, updateProfile, useProfile } from '../storage/profile';
import { SHIFT, useChallenge } from '../train/challenge';
import { dueFailed, loadHistory, recordAttempt } from '../train/history';
import { PuzzleBoard, type PuzzleStatus } from '../train/PuzzleBoard';
import { findPuzzle, pickPuzzles, type Puzzle } from '../train/puzzles';
import { nextRating } from '../train/rating';
import { findTheme } from '../train/themes';

type Mode = 'rated' | 'review';
interface Outcome {
  clean: boolean;
  solved: boolean;
  delta: number | null;
}

/** Escolhe o próximo problema: perto do rating do jogador (modo normal) ou o próximo errado da fila (revisão). */
async function nextPuzzle(mode: Mode, themeId: string | null, skip: ReadonlySet<string>, shift: number, retry: readonly Puzzle[]): Promise<Puzzle | null> {
  if (retry.length > 0) return retry.find((puzzle) => !skip.has(puzzle.id)) ?? null;
  const history = await loadHistory();
  if (mode === 'review') {
    for (const [id, record] of dueFailed(history)) {
      if (skip.has(id)) continue;
      const puzzle = await findPuzzle(id, record.rating);
      if (puzzle) return puzzle;
    }
    return null;
  }
  const r = Math.max(400, (await loadProfile()).puzzle.r + shift);
  const seen = new Set([...history.keys(), ...skip]);
  const [puzzle] = await pickPuzzles({ rating: [r - 120, r + 120], themes: themeId ? [themeId] : undefined, count: 1, exclude: seen });
  if (puzzle) return puzzle;
  // Acabaram os inéditos nessa faixa: vale repetir.
  const [again] = await pickPuzzles({ rating: [r - 200, r + 200], themes: themeId ? [themeId] : undefined, count: 1, exclude: skip });
  return again ?? null;
}

/** Resolver problemas: valendo rating (misturados ou de um tema) ou revisando os que errou. */
export default function PuzzlesPage() {
  const { t, tx, count } = useI18n();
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

  const [puzzle, setPuzzle] = useState<Puzzle | null>(null);
  const [state, setState] = useState<'loading' | 'solving' | 'done' | 'empty' | 'error'>('loading');
  const [status, setStatus] = useState<PuzzleStatus>('playing');
  const [side, setSide] = useState<Side>('w');
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [reveal, setReveal] = useState(0);
  const [hint, setHint] = useState(0);
  const [view, setView] = useState<number | null>(null);
  const [tally, setTally] = useState({ solved: 0, total: 0 });
  const done = useRef(new Set<string>());

  const load = useCallback(() => {
    setState('loading');
    setOutcome(null);
    setReveal(0);
    setHint(0);
    setStatus('playing');
    setView(null);
    nextPuzzle(mode, themeId, done.current, shift.current, mode === 'review' ? retry : []).then(
      (next) => {
        setPuzzle(next);
        setState(next ? 'solving' : 'empty');
      },
      () => setState('error'),
    );
  }, [mode, themeId, retry]);

  useEffect(() => {
    done.current = new Set();
    setTally({ solved: 0, total: 0 });
    load();
  }, [load]);

  const finish = async (result: { solved: boolean; clean: boolean }) => {
    if (!puzzle) return;
    done.current.add(puzzle.id);
    const history = await loadHistory();
    const firstTime = !history.has(puzzle.id);
    await recordAttempt(puzzle, result.clean);
    let delta: number | null = null;
    // O rating só anda na primeira vez que o jogador vê o problema.
    if (mode === 'rated' && firstTime) {
      const current = (await loadProfile()).puzzle;
      const next = nextRating(current, puzzle.rating, result.clean ? 1 : 0);
      delta = next.delta;
      await updateProfile({ puzzle: next.rating });
    }
    void logActivity(mode === 'review' ? 'redone' : 'puzzles');
    setTally((value) => ({ solved: value.solved + (result.clean ? 1 : 0), total: value.total + 1 }));
    setOutcome({ ...result, delta });
    setState('done');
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

  const title = mode === 'review' ? t('train.review') : theme ? tx(theme.name) : t('train.puzzles');

  return (
    <div className="play lesson">
      <section className="play__stage" data-puzzle={puzzle?.id}>
        <div className="play__board">
          {puzzle && (state === 'solving' || state === 'done') && (
            <PuzzleBoard
              key={puzzle.id}
              puzzle={puzzle}
              reveal={reveal}
              hint={hint}
              view={view ?? undefined}
              onStatus={(value, who) => (setStatus(value), setSide(who))}
              onDone={(result) => void finish(result)}
            />
          )}
        </div>
        {(state === 'solving' || state === 'done') && (
          <MoveBar
            side={side}
            kind={state === 'done' && outcome ? (outcome.clean ? 'right' : 'info') : status === 'wrong' ? 'wrong' : status === 'next' ? 'right' : undefined}
            title={
              state === 'done' && outcome ? (
                <>
                  {t(outcome.clean ? 'train.solvedClean' : outcome.solved ? 'train.solvedLate' : 'train.shown')}
                  {outcome.delta !== null && (
                    <span className={`delta delta--${outcome.delta >= 0 ? 'up' : 'down'}`}>
                      {' '}
                      {outcome.delta >= 0 ? '+' : '−'}
                      {Math.abs(outcome.delta)}
                    </span>
                  )}
                </>
              ) : undefined
            }
            actions={
              state === 'done' ? (
                <>
                  <button type="button" className="btn btn--primary btn--large" onClick={load}>
                    {t('learn.nextPuzzle')}
                  </button>
                  <button type="button" className="btn" onClick={analyse}>
                    {t('train.analyse')}
                  </button>
                </>
              ) : (
                <>
                  <button type="button" className="btn" onClick={() => setHint((n) => n + 1)}>
                    {t('learn.hint')}
                  </button>
                  <button type="button" className="btn" onClick={() => setReveal((n) => n + 1)}>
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
            {state === 'solving' && t(status === 'wrong' ? 'bar.again' : status === 'next' ? 'bar.next' : 'bar.best')}
            {state === 'done' && outcome && !outcome.clean && t('train.willReturn')}
          </MoveBar>
        )}
      </section>
      <aside className="panel lesson__panel">
        <header className="lesson__head">
          <Link className="backlink" to="/treinar">
            ‹ {t('nav.train')}
          </Link>
          <p className="lesson__title">{title}</p>
          <p className="lesson__progress">
            {mode === 'rated' ? t('train.yourRating', { n: profile.puzzle.r }) : t('train.reviewNote')}
            {tally.total > 0 && <span>{t('train.tally', tally)}</span>}
          </p>
        </header>

        {theme && state === 'solving' && <p className="fineprint">{tx(theme.about)}</p>}
        {state === 'loading' && <p className="lesson__turn">{t('train.loading')}</p>}
        {state === 'error' && <p className="feedback feedback--wrong">{t('train.loadError')}</p>}
        {state === 'empty' && (
          <>
            <p className="lesson__text">{t(mode === 'review' ? 'train.reviewEmpty' : 'train.noPuzzles')}</p>
            <div className="actions">
              <Link className="btn btn--primary btn--large" to={mode === 'review' ? '/treinar/problemas' : '/treinar'}>
                {t(mode === 'review' ? 'train.solveNew' : 'train.backToTrain')}
              </Link>
            </div>
          </>
        )}

        {state === 'solving' && <p className="fineprint">{t('train.rule')}</p>}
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
            <SolutionStepper at={view ?? puzzle.moves.length} total={puzzle.moves.length} onChange={setView} />
            <p className="fineprint">
              {t('train.puzzleRating', { n: puzzle.rating })}
            </p>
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
      </aside>
    </div>
  );
}
