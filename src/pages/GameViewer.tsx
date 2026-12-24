import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { Chess } from 'chess.js';
import { reviewGame, type GameAnalysis, type GameReview } from '../analysis/review';
import { judgeRetry } from '../analysis/retry';
import { analysisQueue, DEEP_DEPTH, loadAnalysis, QUICK_DEPTH, useAnalysisQueue } from '../analysis/runner';
import { formatEval } from '../analysis/score';
import { Board, type BoardShape } from '../components/Board';
import { ClassIcon } from '../components/ClassIcon';
import { CoachPanel } from '../components/CoachPanel';
import { EvalBar } from '../components/EvalBar';
import { EvalGraph } from '../components/EvalGraph';
import { Gear } from '../components/Gear';
import { More } from '../components/More';
import { MoveList } from '../components/MoveList';
import { PromotionPicker } from '../components/PromotionPicker';
import { ReviewCount } from '../components/ReviewCount';
import { Tabs } from '../components/Tabs';
import type { Side } from '../chess/clock';
import { destsOf, isPromotion, other, uciToMove, type Outcome, type Result } from '../chess/game';
import { parsePgn, type ParsedGame } from '../chess/pgn';
import { useI18n } from '../i18n';
import { deleteGame, getGame, saveGame, type SavedGame } from '../storage/games';
import { playClass, playMove } from '../sound';
import { useSettings } from '../storage/settings';
import type { AnalysisRequest } from './AnalysisBoard';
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
  const wanted = (useLocation().state as { ply?: number } | null)?.ply;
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
  /** tentando achar o lance certo no lugar de um erro: em que lance, o que jogou e como foi */
  const [retry, setRetry] = useState<{ ply: number; state: 'solving' | 'checking' | 'best' | 'good' | 'worse'; san?: string; fen?: string } | null>(null);
  const [answerAt, setAnswerAt] = useState<number | null>(null);
  const [promotion, setPromotion] = useState<{ from: string; to: string } | null>(null);
  const [syncKey, setSyncKey] = useState(0);
  const judging = useRef<AbortController | null>(null);
  useEffect(() => {
    judging.current?.abort();
    setRetry(null);
    setAnswerAt(null);
    setPromotion(null);
  }, [ply, id]);
  useEffect(() => () => judging.current?.abort(), []);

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
          setPly(Math.min(wanted ?? parsed.moves.length, parsed.moves.length));
        } catch {
          setLoaded({ status: 'unreadable', game });
        }
      },
      () => alive && setLoaded({ status: 'missing' }),
    );
    return () => {
      alive = false;
    };
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps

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

  // Os erros da pessoa (ou dos dois lados, se não se sabe quem ela é).
  const errors = useMemo(() => {
    const mine = loaded.status === 'ok' ? loaded.game.userColor : undefined;
    return (review?.moves ?? []).filter((move) => (move.class === 'mistake' || move.class === 'blunder') && (!mine || move.side === mine)).map((move) => move.ply);
  }, [review, loaded]);
  // Partida já analisada abre no primeiro erro, que é o que há para aprender ali.
  const opened = useRef<string | null>(null);
  useEffect(() => {
    if (!review || opened.current === id) return;
    opened.current = id;
    if (wanted === undefined && errors.length > 0) setPly((value) => (value === total ? errors[0] : value));
  }, [review]); // eslint-disable-line react-hooks/exhaustive-deps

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

  // A posição em que a partida abre fica em silêncio; daí em diante, cada lance mostrado tem o som dele.
  const heard = useRef<{ id: string; ply: number } | null>(null);
  useEffect(() => {
    if (loaded.status !== 'ok') return;
    const before = heard.current;
    heard.current = { id: loaded.game.id, ply };
    if (!before || before.id !== loaded.game.id || before.ply === ply || ply === 0 || !settings.sound) return;
    playMove(loaded.parsed.moves[ply - 1].san);
    if (review) playClass(review.moves[ply - 1].class);
  }, [ply, loaded]); // eslint-disable-line react-hooks/exhaustive-deps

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

  const beforeError = retry ? (retry.ply === 1 ? parsed.startFen : parsed.moves[retry.ply - 2].fen) : null;
  const tryMove = async (from: string, to: string, promo?: string) => {
    if (!retry || !beforeError || !analysis) return;
    const test = new Chess(beforeError);
    let made: string;
    try {
      made = test.move({ from, to, promotion: promo }).san;
    } catch {
      return setSyncKey((key) => key + 1);
    }
    if (settings.sound) playMove(made);
    const at = { ply: retry.ply, san: made, fen: test.fen() };
    if (made === sans[retry.ply - 1]) {
      setSyncKey((key) => key + 1);
      return setRetry({ ...at, state: 'worse', fen: undefined });
    }
    setRetry({ ...at, state: 'checking' });
    judging.current?.abort();
    const controller = new AbortController();
    judging.current = controller;
    const verdict = await judgeRetry(beforeError, from + to + (promo ?? ''), analysis.positions[retry.ply - 1].best, controller.signal).catch(() => 'worse' as const);
    if (controller.signal.aborted) return;
    setSyncKey((key) => key + 1);
    setRetry({ ...at, state: verdict, fen: verdict === 'worse' ? undefined : at.fen });
  };
  const retryChess = beforeError ? new Chess(retry!.fen ?? beforeError) : null;
  const solving = retry?.state === 'solving' || retry?.state === 'worse';
  const setSide = async (color: Side | undefined) => {
    const next = { ...game, userColor: color };
    await saveGame(next);
    setLoaded({ status: 'ok', game: next, parsed });
  };
  const previousError = [...errors].reverse().find((value) => value < ply);
  const nextError = errors.find((value) => value > ply);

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

  const sideChooser = game.source !== 'bot' && game.source !== 'friend' && (
    <fieldset className="field">
      <legend>{t('viewer.mySide')}</legend>
      <div className="segmented">
        {([['w', t('side.w')], ['b', t('side.b')], [undefined, t('viewer.notMine')]] as const).map(([value, label]) => (
          <label key={label} className="segmented__option">
            <input type="radio" name="my-side" checked={game.userColor === value} onChange={() => void setSide(value)} />
            <span>{label}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );

  return (
    <div className="play">
      <section className="play__stage">
        {side(other(bottom))}
        <div className={`play__board${review ? ' play__board--bar' : ''}`}>
          {review && <EvalBar value={evaluation} orientation={bottom} />}
          <Board
            fen={retryChess?.fen() ?? position.fen}
            orientation={bottom}
            turn={(retryChess?.turn() as Side | undefined) ?? position.turn}
            lastMove={retry ? undefined : position.lastMove}
            check={retryChess?.inCheck() ?? position.check}
            coordinates={settings.coordinates}
            shapes={retry ? [] : shapes}
            badge={retry ? null : badge}
            syncKey={syncKey}
            movable={solving ? (retryChess!.turn() as Side) : undefined}
            dests={solving ? destsOf(retryChess!) : undefined}
            onMove={(from, to) => (retryChess && isPromotion(retryChess, from, to) ? setPromotion({ from, to }) : void tryMove(from, to))}
          />
          {promotion && retryChess && (
            <PromotionPicker
              side={retryChess.turn() as Side}
              onCancel={() => {
                setPromotion(null);
                setSyncKey((key) => key + 1);
              }}
              onPick={(piece) => {
                setPromotion(null);
                void tryMove(promotion.from, promotion.to, piece);
              }}
            />
          )}
        </div>
        {side(bottom)}
      </section>

      <aside className="panel panel--revisao">
        <Link className="backlink" to="/partidas">
          ‹ {t('viewer.back')}
        </Link>
        <div className="result result--compact">
          <Gear />
          <h1 className="result__headline">
            {resultLabel(game.result)} <span className="result__summary">{summary}</span>
          </h1>
          <p className="result__reason">
            {gameDate(game, lang)}
            {review?.opening ? `, ${tx(review.opening.name)}` : game.event && game.source === 'import' ? `, ${game.event}` : ''}
          </p>
        </div>

        {/* Falta saber: pergunta à vista. Já respondido: fica no menu, para corrigir. */}
        {!game.userColor && sideChooser}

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
                      <ClassIcon kind={currentMove.class} /> {t(`class.${currentMove.class}`)}
                    </span>
                    <strong>
                      {moveNumber(currentMove.ply)} {san(currentMove.san)}
                    </strong>
                    {evaluation && <span className="movecard__eval">{formatEval(evaluation)}</span>}
                  </p>
                  {currentMove.bestSan && currentMove.class !== 'best' && currentMove.class !== 'great' && currentMove.loss >= 2 && (errors.includes(ply) && answerAt !== ply ? (
                    <div className="actions">
                      {retry ? (
                        <>
                          <p className="movecard__line" role="status">
                            {t(`retry.${retry.state}`, { move: san(retry.san ?? '') })}
                          </p>
                          <button type="button" className="btn" onClick={() => setRetry(null)}>
                            {t('retry.back')}
                          </button>
                        </>
                      ) : (
                        <button type="button" className="btn" onClick={() => setRetry({ ply, state: 'solving' })}>
                          {t('retry.start')}
                        </button>
                      )}
                      <button type="button" className="linkbtn" onClick={() => (setRetry(null), setAnswerAt(ply))}>
                        {t('learn.showAnswer')}
                      </button>
                    </div>
                  ) : (
                    <p className="movecard__best">
                      {t('review.best', { move: san(currentMove.bestSan) })}{' '}
                      <button type="button" className="linkbtn" onClick={() => setPly(ply - 1)}>
                        {t('review.show')}
                      </button>
                    </p>
                  ))}
                </>
              ) : (
                <p className="movecard__head">
                  <strong>{t('review.start')}</strong>
                  {evaluation && <span className="movecard__eval">{formatEval(evaluation)}</span>}
                </p>
              )}
              {currentMove && <p className="movecard__line">{t(`class.${currentMove.class}.help`)}</p>}
            </div>
            {errors.length > 0 && (
              <div className="erros">
                <button type="button" className="btn" onClick={() => setPly(previousError!)} disabled={previousError === undefined} aria-label={t('review.prevError')}>
                  ‹ {t('review.error')}
                </button>
                <button type="button" className="btn" onClick={() => setPly(nextError!)} disabled={nextError === undefined} aria-label={t('review.nextError')}>
                  {t('review.error')} ›
                </button>
              </div>
            )}
          </>
        )}

        {review && analysis ? (
          <Tabs
            keep
            label={t('review.tabs')}
            tabs={[
              {
                id: 'summary',
                label: t('review.summary'),
                content: (
                  <>
                    <ReviewCount review={review} names={names} ply={ply} onSelect={setPly} />
                    <dl className="fases">
                      {(['open', 'mid', 'end'] as const).map((phase) => (
                        <div key={phase}>
                          <dt>{t(`review.phase.${phase}`)}</dt>
                          <dd>
                            {review.w.phases[phase].accuracy?.toFixed(0) ?? '–'} / {review.b.phases[phase].accuracy?.toFixed(0) ?? '–'}
                          </dd>
                        </div>
                      ))}
                    </dl>
                  {pvSan.length > 0 && (
                    <p className="movecard__line">
                      <span className="movecard__label">{t('review.line')}</span> {pvSan.map(san).join(' ')}
                    </p>
                  )}
                  <p className="fineprint">{t('review.depth', { n: analysis?.depth ?? 0 })}</p>
                  </>
                ),
              },
              { id: 'moves', label: t('moves.title'), content: <MoveList moves={sans} current={ply} onSelect={setPly} marks={review?.moves.map((m) => m.class)} /> },
              { id: 'coach', label: t('coach.title'), content: <CoachPanel game={game} parsed={parsed} analysis={analysis} review={review} ply={ply} /> },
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
            <button type="button" className="btn" onClick={() => navigate('/analise', { state: { startFen: parsed.startFen, moves: sans, cursor: ply, side: bottom, gameId: game.id } satisfies AnalysisRequest })}>
              {t('review.openBoard')}
            </button>
            <More label={t('actions.more')}>
              {review && analysis && analysis.depth < DEEP_DEPTH && !analyzing && !waiting && (
                <button type="button" className="btn" onClick={() => analysisQueue.enqueue([game.id], DEEP_DEPTH)}>
                  {t('review.deeper')}
                </button>
              )}
              {game.userColor && sideChooser}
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
