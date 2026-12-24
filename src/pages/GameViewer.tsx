import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Chess } from 'chess.js';
import { reviewGame, MOVE_CLASSES, CLASS_GLYPH, type GameAnalysis, type GameReview } from '../analysis/review';
import { analysisQueue, DEEP_DEPTH, loadAnalysis, QUICK_DEPTH, useAnalysisQueue } from '../analysis/runner';
import { formatEval } from '../analysis/score';
import { Board, type BoardShape } from '../components/Board';
import { CoachPanel } from '../components/CoachPanel';
import { EvalBar } from '../components/EvalBar';
import { EvalGraph } from '../components/EvalGraph';
import { More } from '../components/More';
import { MoveList } from '../components/MoveList';
import { Tabs } from '../components/Tabs';
import type { Side } from '../chess/clock';
import { other, uciToMove, type Outcome, type Result } from '../chess/game';
import { parsePgn, type ParsedGame } from '../chess/pgn';
import { useI18n } from '../i18n';
import { deleteGame, getGame, type SavedGame } from '../storage/games';
import { useSettings } from '../storage/settings';
import { gameDate, playerNames, resultLabel } from './Games';
import { outcomeText } from './Play';

type Loaded =
  | { status: 'loading' }
  | { status: 'missing' }
  | { status: 'unreadable'; game: SavedGame }
  | { status: 'ok'; game: SavedGame; parsed: ParsedGame };

function download(filename: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/x-chess-pgn' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

/** Converte uma linha do motor (UCI) para a notação comum, a partir de uma posição. */
export function pvToSan(fen: string, pv: readonly string[], max = 8): string[] {
  const chess = new Chess(fen);
  const out: string[] = [];
  for (const uci of pv.slice(0, max)) {
    try {
      out.push(chess.move(uciToMove(uci)).san);
    } catch {
      break;
    }
  }
  return out;
}

export function GameViewer() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const i18n = useI18n();
  const { t, lang, san, tx } = i18n;
  const { settings } = useSettings();
  const queue = useAnalysisQueue();

  const [loaded, setLoaded] = useState<Loaded>({ status: 'loading' });
  const [analysis, setAnalysis] = useState<GameAnalysis | null>(null);
  const [ply, setPly] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [copied, setCopied] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);

  useEffect(() => {
    let alive = true;
    setLoaded({ status: 'loading' });
    getGame(id).then(
      (game) => {
        if (!alive) return;
        if (!game) return setLoaded({ status: 'missing' });
        try {
          const parsed = parsePgn(game.pgn);
          setLoaded({ status: 'ok', game, parsed });
          setPly(parsed.moves.length);
        } catch {
          setLoaded({ status: 'unreadable', game });
        }
      },
      () => alive && setLoaded({ status: 'missing' }),
    );
    return () => {
      alive = false;
    };
  }, [id]);

  // A análise é carregada ao abrir e de novo sempre que a fila termina uma partida.
  useEffect(() => {
    let alive = true;
    loadAnalysis(id).then(
      (found) => alive && setAnalysis(found ?? null),
      () => undefined,
    );
    return () => {
      alive = false;
    };
  }, [id, queue.version]);

  const total = loaded.status === 'ok' ? loaded.parsed.moves.length : 0;

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.target instanceof HTMLElement && /^(INPUT|TEXTAREA|SELECT)$/.test(event.target.tagName)) return;
      if (event.key === 'ArrowLeft') setPly((value) => Math.max(0, value - 1));
      else if (event.key === 'ArrowRight') setPly((value) => Math.min(total, value + 1));
      else if (event.key === 'Home') setPly(0);
      else if (event.key === 'End') setPly(total);
      else return;
      event.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [total]);

  const review = useMemo<GameReview | null>(() => {
    if (loaded.status !== 'ok' || !analysis) return null;
    if (analysis.positions.length !== loaded.parsed.moves.length + 1) return null;
    return reviewGame(loaded.parsed, analysis);
  }, [loaded, analysis]);

  const position = useMemo(() => {
    if (loaded.status !== 'ok') return null;
    const { parsed } = loaded;
    const fen = ply === 0 ? parsed.startFen : parsed.moves[ply - 1].fen;
    const chess = new Chess(fen);
    const last = ply === 0 ? undefined : parsed.moves[ply - 1];
    return {
      fen,
      turn: chess.turn() as Side,
      check: chess.inCheck(),
      lastMove: last ? ([last.from, last.to] as [string, string]) : undefined,
    };
  }, [loaded, ply]);

  const evaluation = review && analysis ? (analysis.positions[ply] ?? null) : null;
  const shapes = useMemo<BoardShape[]>(
    () => (evaluation?.best ? [{ at: evaluation.best, brush: 'green' }] : []),
    [evaluation],
  );

  const badge = useMemo(() => {
    const move = review && ply > 0 ? review.moves[ply - 1] : null;
    return move && position?.lastMove ? { at: position.lastMove[1], kind: move.class } : null;
  }, [review, ply, position]);

  if (loaded.status === 'loading') return null;

  if (loaded.status !== 'ok' || !position) {
    return (
      <div className="page">
        <p className="empty">{t(loaded.status === 'missing' ? 'viewer.notFound' : 'viewer.unreadable')}</p>
        <Link className="btn" to="/partidas">
          {t('viewer.back')}
        </Link>
      </div>
    );
  }

  const { game, parsed } = loaded;
  const names = playerNames(game, i18n);
  const bottom: Side = flipped ? other(game.userColor ?? 'w') : (game.userColor ?? 'w');
  const sans = parsed.moves.map((m) => m.san);

  const decided = game.result === '1-0' || game.result === '0-1' || game.result === '1/2-1/2';
  let summary = t('viewer.unfinished');
  if (decided) {
    const result = game.result as Result;
    const winner = result === '1-0' ? 'w' : result === '0-1' ? 'b' : null;
    if (game.reason) {
      const outcome: Outcome = { result, winner, reason: game.reason };
      const text = outcomeText(i18n, outcome, game.userColor);
      summary = `${text.headline} ${text.reason}`;
    } else if (game.userColor) {
      summary = winner === null ? t('outcome.draw') : t(winner === game.userColor ? 'outcome.win' : 'outcome.loss');
    } else {
      summary = winner === null ? t('outcome.draw') : t(winner === 'w' ? 'outcome.whiteWins' : 'outcome.blackWins');
    }
  }

  const copy = async () => {
    await navigator.clipboard.writeText(game.pgn);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2000);
  };

  const analyzing = queue.current?.gameId === game.id ? queue.current : null;
  const waiting = queue.pending.includes(game.id);
  const currentMove = review && ply > 0 ? review.moves[ply - 1] : null;
  const pvSan = evaluation?.pv ? pvToSan(position.fen, evaluation.pv) : [];
  const moveNumber = (p: number) => `${Math.ceil(p / 2)}${p % 2 === 1 ? '.' : '…'}`;

  const side = (color: Side) => {
    const elo = color === 'w' ? game.whiteElo : game.blackElo;
    const acc = review ? review[color].accuracy : null;
    return (
      <div className="strip">
        <span className={`strip__dot strip__dot--${color}`} aria-hidden="true" />
        <span className="strip__name">{color === 'w' ? names.white : names.black}</span>
        {elo && <span className="strip__status">{elo}</span>}
        {acc !== null && (
          <span className="strip__accuracy" title={t('review.accuracy')}>
            {acc.toFixed(1)}%
          </span>
        )}
      </div>
    );
  };

  return (
    <div className="play">
      <section className="play__stage">
        {side(other(bottom))}
        <div className={`play__board${review ? ' play__board--bar' : ''}`}>
          {review && <EvalBar value={evaluation} orientation={bottom} />}
          <Board
            fen={position.fen}
            orientation={bottom}
            turn={position.turn}
            lastMove={position.lastMove}
            check={position.check}
            coordinates={settings.coordinates}
            shapes={shapes}
            badge={badge}
          />
        </div>
        {side(bottom)}
      </section>

      <aside className="panel panel--revisao">
        <Link className="backlink" to="/partidas">
          ‹ {t('viewer.back')}
        </Link>
        <div className="result result--compact">
          <h1 className="result__headline">
            {resultLabel(game.result)} <span className="result__summary">{summary}</span>
          </h1>
          <p className="result__reason">
            {gameDate(game, lang)}
            {review?.opening ? `, ${tx(review.opening.name)}` : game.event && game.source === 'import' ? `, ${game.event}` : ''}
          </p>
        </div>

        {!review && !analyzing && !waiting && (
          <div className="callout">
            <p>{t('review.notAnalyzed')}</p>
            <button type="button" className="btn btn--primary" onClick={() => analysisQueue.enqueue([game.id], QUICK_DEPTH)}>
              {t('review.analyze')}
            </button>
          </div>
        )}
        {(analyzing || waiting) && (
          <div className="callout" role="status">
            <p>
              {analyzing && analyzing.total > 0
                ? t('review.analyzing', { done: analyzing.done, total: analyzing.total })
                : t('review.waiting')}
            </p>
            <progress className="meter" value={analyzing?.done ?? 0} max={analyzing?.total || 1} />
            <button type="button" className="btn btn--quiet" onClick={() => analysisQueue.cancel()}>
              {t('review.cancel')}
            </button>
          </div>
        )}

        {review && analysis && (
          <>
            <EvalGraph
              positions={analysis.positions}
              moves={review.moves}
              current={ply}
              onSelect={setPly}
              label={t('review.graph')}
            />
            <div className="movecard" aria-live="polite">
              {currentMove ? (
                <>
                  <p className="movecard__head">
                    <span className={`tag tag--${currentMove.class}`}>
                      {CLASS_GLYPH[currentMove.class] ?? ''} {t(`class.${currentMove.class}`)}
                    </span>
                    <strong>
                      {moveNumber(currentMove.ply)} {san(currentMove.san)}
                    </strong>
                    {evaluation && <span className="movecard__eval">{formatEval(evaluation)}</span>}
                  </p>
                  {currentMove.bestSan && currentMove.class !== 'best' && currentMove.class !== 'great' && currentMove.loss >= 2 && (
                    <p className="movecard__best">
                      {t('review.best', { move: san(currentMove.bestSan) })}{' '}
                      <button type="button" className="linkbtn" onClick={() => setPly(ply - 1)}>
                        {t('review.show')}
                      </button>
                    </p>
                  )}
                </>
              ) : (
                <p className="movecard__head">
                  <strong>{t('review.start')}</strong>
                  {evaluation && <span className="movecard__eval">{formatEval(evaluation)}</span>}
                </p>
              )}
              {currentMove && <p className="movecard__line">{t(`class.${currentMove.class}.help`)}</p>}
            </div>
          </>
        )}

        {review && analysis ? (
          <Tabs
            keep
            label={t('review.tabs')}
            tabs={[
              { id: 'moves', label: t('moves.title'), content: <MoveList moves={sans} current={ply} onSelect={setPly} marks={review?.moves.map((m) => m.class)} /> },
              { id: 'coach', label: t('coach.title'), content: <CoachPanel game={game} parsed={parsed} analysis={analysis} review={review} ply={ply} /> },
              {
                id: 'summary',
                label: t('review.summary'),
                content: (
                  <>
                  <table className="summary__table">
                    <thead>
                      <tr>
                        <th scope="col" />
                        <th scope="col">{names.white}</th>
                        <th scope="col">{names.black}</th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr>
                        <th scope="row">{t('review.accuracy')}</th>
                        <td>{review.w.accuracy.toFixed(1)}%</td>
                        <td>{review.b.accuracy.toFixed(1)}%</td>
                      </tr>
                      {(['open', 'mid', 'end'] as const).map((phase) => (
                        <tr key={phase}>
                          <th scope="row">{t(`review.phase.${phase}`)}</th>
                          <td>{review.w.phases[phase].accuracy?.toFixed(1) ?? '–'}</td>
                          <td>{review.b.phases[phase].accuracy?.toFixed(1) ?? '–'}</td>
                        </tr>
                      ))}
                      {MOVE_CLASSES.filter((c) => review.w.counts[c] + review.b.counts[c] > 0).map((c) => (
                        <tr key={c}>
                          <th scope="row">
                            <span className={`tag tag--${c}`}>{t(`class.${c}`)}</span>
                          </th>
                          <td>{review.w.counts[c]}</td>
                          <td>{review.b.counts[c]}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {pvSan.length > 0 && (
                    <p className="movecard__line">
                      <span className="movecard__label">{t('review.line')}</span> {pvSan.map(san).join(' ')}
                    </p>
                  )}
                  <p className="fineprint">{t('review.depth', { n: analysis?.depth ?? 0 })}</p>
                  </>
                ),
              },
            ]}
          />
        ) : (
          <MoveList moves={sans} current={ply} onSelect={setPly} marks={review?.moves.map((m) => m.class)} />
        )}

        <div className="stepper">
          <button type="button" className="btn" onClick={() => setPly(0)} disabled={ply === 0} aria-label={t('viewer.first')}>
            «
          </button>
          <button
            type="button"
            className="btn"
            onClick={() => setPly(Math.max(0, ply - 1))}
            disabled={ply === 0}
            aria-label={t('viewer.prev')}
          >
            ‹
          </button>
          <button
            type="button"
            className="btn"
            onClick={() => setPly(Math.min(total, ply + 1))}
            disabled={ply === total}
            aria-label={t('viewer.next')}
          >
            ›
          </button>
          <button type="button" className="btn" onClick={() => setPly(total)} disabled={ply === total} aria-label={t('viewer.last')}>
            »
          </button>
        </div>

        {confirmingDelete ? (
          <div className="actions actions--confirm">
            <p>{t('games.deleteQuestion')}</p>
            <button
              type="button"
              className="btn btn--danger"
              onClick={async () => {
                await deleteGame(game.id);
                navigate('/partidas');
              }}
            >
              {t('games.deleteYes')}
            </button>
            <button type="button" className="btn" onClick={() => setConfirmingDelete(false)}>
              {t('games.deleteNo')}
            </button>
          </div>
        ) : (
          <div className="actions">
            <button type="button" className="btn" onClick={() => setFlipped((value) => !value)}>
              {t('play.flip')}
            </button>
            <More label={t('actions.more')}>
              <button
                type="button"
                className="btn"
                onClick={() => navigate('/analise', { state: { startFen: parsed.startFen, moves: sans.slice(0, ply) } })}
              >
                {t('review.openBoard')}
              </button>
              {review && analysis && analysis.depth < DEEP_DEPTH && !analyzing && !waiting && (
                <button type="button" className="btn" onClick={() => analysisQueue.enqueue([game.id], DEEP_DEPTH)}>
                  {t('review.deeper')}
                </button>
              )}
              <button type="button" className="btn" onClick={copy}>
                {t(copied ? 'viewer.copied' : 'viewer.copy')}
              </button>
              <button type="button" className="btn" onClick={() => download(`${game.id}.pgn`, game.pgn)}>
                {t('viewer.download')}
              </button>
              <button type="button" className="btn btn--quiet-danger" onClick={() => setConfirmingDelete(true)}>
                {t('games.delete')}
              </button>
            </More>
          </div>
        )}
      </aside>
    </div>
  );
}
