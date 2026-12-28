import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { Chess } from 'chess.js';
import { isError, isMoment, reviewGame, type GameAnalysis, type GameReview } from '../analysis/review';
import { explainMove, explainText } from '../analysis/explain';
import { judgeRetry } from '../analysis/retry';
import { formatEval } from '../analysis/score';
import { studyFromPgn } from '../analysis/study';
import { analysisQueue, DEEP_DEPTH, loadAnalysis, QUICK_DEPTH, useAnalysisQueue } from '../analysis/runner';
import { Board, type BoardShape } from '../components/Board';
import { ClassIcon } from '../components/ClassIcon';
import { CoachFace } from '../components/Coach';
import { CoachPanel } from '../components/CoachPanel';
import { EvalBar } from '../components/EvalBar';
import { EvalGraph } from '../components/EvalGraph';
import { gamesPath } from '../components/gamesReturn';
import { Gear } from '../components/Gear';
import { More } from '../components/More';
import { MoveList } from '../components/MoveList';
import { PromotionPicker } from '../components/PromotionPicker';
import { ReviewCount } from '../components/ReviewCount';
import { Tabs } from '../components/Tabs';
import type { Side } from '../chess/clock';
import { destsOf, isPromotion, other, uciToMove, type Outcome, type Result } from '../chess/game';
import { parsePgn, uciOf, type ParsedGame } from '../chess/pgn';
import { moveNumberOf, pliesBefore } from '../chess/position';
import { useI18n } from '../i18n';
import { logActivity } from '../progress/day';
import { nextMistake, type MistakeRecord } from '../progress/plan';
import { updateData } from '../storage/data';
import { deleteGame, getGame, updateGame, type SavedGame } from '../storage/games';
import { playClass, playMove } from '../sound';
import { useSettings } from '../storage/settings';
import type { AnalysisRequest } from './AnalysisBoard';
import { gameDate, playerNames, resultLabel } from './Games';
import { outcomeText } from './Play';

const icon = (path: string) => (
  <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d={path} />
  </svg>
);
const ICONS = {
  more: icon('M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01'),
  best: icon('M12 3.500l2.600 5.400 5.900.8-4.300 4.100 1.100 5.900-5.300-2.900-5.300 2.900 1.100-5.900-4.300-4.100 5.900-.8z'),
  retry: icon('M4 5v5h5M4.500 10a8 8 0 1 1-.4 4'),
};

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

/** A resposta que castiga um lance, posição por posição, para ver no tabuleiro. */
function playLine(fen: string, line: readonly string[]) {
  const chess = new Chess(fen);
  const steps: Array<{ fen: string; san: string; move: [string, string]; check: boolean; mate: boolean }> = [];
  for (const uci of line) {
    try {
      const { san, from, to } = chess.move(uciToMove(uci));
      steps.push({ fen: chess.fen(), san, move: [from, to], check: chess.inCheck(), mate: chess.isCheckmate() });
    } catch {
      break;
    }
  }
  return steps;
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
  const [copied, setCopied] = useState<boolean | 'failed'>(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  /** tentando achar o lance certo no lugar de um erro: em que lance, o que jogou e como foi */
  const [retry, setRetry] = useState<{ ply: number; state: 'solving' | 'checking' | 'best' | 'good' | 'worse' | 'failed'; san?: string; fen?: string; missed?: boolean; counted?: boolean } | null>(null);
  /** a resposta já foi mostrada neste lance */
  const [answered, setAnswered] = useState(false);
  /** o que está no tabuleiro no lugar do lance: o melhor lance, ou a sequência que castiga o erro (e em que passo) */
  const [view, setView] = useState<'answer' | number | null>(null);
  const [promotion, setPromotion] = useState<{ from: string; to: string } | null>(null);
  const [syncKey, setSyncKey] = useState(0);
  /** a folha com o resumo e as opções */
  const [sheet, setSheet] = useState(false);
  const judging = useRef<AbortController | null>(null);
  useEffect(() => {
    judging.current?.abort();
    setRetry(null);
    setAnswered(false);
    setView(null);
    setPromotion(null);
    setSheet(false);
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
  /** quantos lances tem a sequência aberta no tabuleiro (0: nenhuma) */
  const steps = useRef(0);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.target instanceof HTMLElement && /^(INPUT|TEXTAREA|SELECT)$/.test(event.target.tagName)) return;
      // Com a sequência aberta, as setas andam nela.
      if (event.key === 'Escape') setSheet(false);
      else if (steps.current > 0 && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) setView((at) => (typeof at === 'number' ? Math.max(1, Math.min(steps.current, at + (event.key === 'ArrowLeft' ? -1 : 1))) : at));
      else if (event.key === 'ArrowLeft') setPly((value) => Math.max(0, value - 1));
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
  }, [loaded.status === 'ok' && loaded.parsed, analysis]); // eslint-disable-line react-hooks/exhaustive-deps

  // Os erros da pessoa (ou dos dois lados, se não se sabe quem ela é).
  const errors = useMemo(() => {
    const mine = loaded.status === 'ok' ? loaded.game.userColor : undefined;
    return (review?.moves ?? []).filter((move) => isError(move.class) && (!mine || move.side === mine)).map((move) => move.ply);
  }, [review, loaded]);
  // Os lances que pedem parada: é por eles que o botão "Seguinte" passa.
  const moments = useMemo(() => {
    const mine = loaded.status === 'ok' ? loaded.game.userColor : undefined;
    return (review?.moves ?? []).filter((move) => isMoment(move, mine)).map((move) => move.ply);
  }, [review, loaded]);
  // Partida já analisada abre no primeiro deles, que é o que há para ver ali.
  const opened = useRef<string | null>(null);
  useEffect(() => {
    if (!review || opened.current === id) return;
    opened.current = id;
    if (wanted === undefined && moments.length > 0) setPly((value) => (value === total ? moments[0] : value));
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

  const evaluation = review?.positions[ply] ?? null;
  const currentMove = review && ply > 0 ? review.moves[ply - 1] : null;
  const fenBefore = loaded.status !== 'ok' || ply === 0 ? null : ply === 1 ? loaded.parsed.startFen : loaded.parsed.moves[ply - 2].fen;

  // Por que o lance foi ruim e o que vem depois dele, tirado da análise que já está pronta.
  const why = useMemo(() => {
    if (!review || !currentMove || !fenBefore || loaded.status !== 'ok' || !(isError(currentMove.class) || currentMove.class === 'inaccuracy')) return null;
    return explainMove({ fenBefore, move: uciOf(loaded.parsed.moves[ply - 1]), before: review.positions[ply - 1], after: review.positions[ply] });
  }, [review, currentMove, fenBefore, loaded, ply]);
  const punish = useMemo(() => (why && position ? playLine(position.fen, why.punish) : []), [why, position]);
  const step = typeof view === 'number' ? punish[view - 1] : undefined;
  steps.current = step ? punish.length : 0;

  // Cada seta tem a sua legenda embaixo do lance: sem ela, o iniciante não sabe de quem é a jogada.
  const arrows = useMemo<Array<{ at: string; brush: 'green' | 'red' | 'yellow'; label: 'best' | 'played' | 'reply' | 'next' }>>(() => {
    if (step) return [];
    if (view === 'answer' && currentMove?.bestUci && position?.lastMove)
      return [
        { at: position.lastMove.join(''), brush: 'yellow', label: 'played' },
        { at: currentMove.bestUci, brush: 'green', label: 'best' },
      ];
    if (why && punish.length > 0) return [{ at: punish[0].move.join(''), brush: 'red', label: 'reply' }];
    return evaluation?.best ? [{ at: evaluation.best, brush: 'green', label: 'next' }] : [];
  }, [step, view, currentMove, position, why, punish, evaluation]);
  const shapes = useMemo<BoardShape[]>(() => arrows.map(({ at, brush }) => ({ at: at.slice(0, 4), brush })), [arrows]);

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
        <Link className="btn" to={gamesPath()}>
          {t('viewer.back')}
        </Link>
      </div>
    );
  }

  const { game, parsed } = loaded;
  const names = playerNames(game, i18n);
  const percent = new Intl.NumberFormat(lang === 'pt' ? 'pt-BR' : 'en', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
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
    setCopied(
      await navigator.clipboard.writeText(game.pgn).then(
        () => true,
        () => 'failed' as const,
      ),
    );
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
      return setRetry({ ...at, state: 'worse', fen: undefined, missed: true });
    }
    setRetry({ ...at, state: 'checking' });
    judging.current?.abort();
    const controller = new AbortController();
    judging.current = controller;
    const verdict = await judgeRetry(beforeError, from + to + (promo ?? ''), analysis.positions[retry.ply - 1].best, controller.signal).catch(() => 'failed' as const);
    if (controller.signal.aborted) return;
    setSyncKey((key) => key + 1);
    const right = verdict === 'best' || verdict === 'good';
    // Achou de primeira: vale como erro treinado, igual ao treino de Seus erros.
    const counted = right && !retry.missed && !answered && game.userColor === review?.moves[retry.ply - 1].side;
    if (counted) {
      void updateData<MistakeRecord | undefined>('train', `mistake:${game.id}:${retry.ply}`, undefined, (old) => nextMistake(old, true));
      void logActivity('mistakes');
    }
    setRetry({ ...at, state: verdict, fen: right ? at.fen : undefined, missed: retry.missed || verdict === 'worse', counted });
  };
  const retryChess = beforeError ? new Chess(retry!.fen ?? beforeError) : null;
  const solving = retry?.state === 'solving' || retry?.state === 'worse' || retry?.state === 'failed';
  const setSide = async (color: Side | undefined) => {
    const next = await updateGame(game.id, (latest) => ({ ...latest, userColor: color }));
    setLoaded(next ? { status: 'ok', game: next, parsed } : { status: 'missing' });
  };
  const nextMoment = moments.find((value) => value > ply);

  const analyzing = queue.current?.gameId === game.id ? queue.current : null;
  const waiting = queue.pending.includes(game.id);
  const pvSan = evaluation?.pv ? pvToSan(position.fen, evaluation.pv) : [];
  const moveNumber = (p: number) => {
    const { number, side: mover } = moveNumberOf(parsed.startFen, p);
    return `${number}${mover === 'w' ? '.' : '…'}`;
  };
  // Enquanto a pessoa ainda pode procurar, o texto não entrega o lance que faltou.
  const searching = errors.includes(ply) && !answered && retry?.state !== 'best' && retry?.state !== 'good';
  const reason = !currentMove
    ? ''
    : why && searching && why.kind.startsWith('missed')
      ? t(why.kind.startsWith('missedMate') ? 'review.missedMate' : 'review.missedChance')
      : why
        ? explainText(why, i18n)
        : t(`class.${currentMove.class}.help`);
  const showAnswer = () => {
    setRetry(null);
    setAnswered(true);
    setView('answer');
  };
  const canTrain = ply > 0 && errors.length > 0 && nextMoment === undefined && game.userColor !== undefined;
  const better = Boolean(currentMove?.bestSan && currentMove.loss >= 2 && currentMove.bestSan !== currentMove.san);
  // A cara do treinador acompanha o lance ou, na nova tentativa, a resposta da pessoa.
  const happy = retry ? retry.state === 'best' || retry.state === 'good' : currentMove?.class === 'brilliant' || currentMove?.class === 'great' || currentMove?.class === 'best';
  const worried = retry ? retry.state === 'worse' : Boolean(currentMove && isError(currentMove.class));
  const mood = happy ? ' movecard--forte' : worried ? ' movecard--erro' : '';
  const nextButton = canTrain ? (
    <Link className="btn btn--primary" to={`/treinar/erros?partida=${encodeURIComponent(game.id)}`}>
      {t('review.train')}
    </Link>
  ) : (
    <button type="button" className="btn btn--primary" onClick={() => setPly(nextMoment!)} disabled={nextMoment === undefined}>
      {t('review.next')}
    </button>
  );

  // Vistos todos, e sem erro para treinar: o que falta ver é o resumo.
  const barButton =
    nextMoment === undefined && !canTrain ? (
      <button type="button" className="btn btn--primary" onClick={() => setSheet(true)}>
        {t('review.summary')}
      </button>
    ) : (
      nextButton
    );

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
            <span className="visually-hidden">{t('review.accuracy')} </span>
            {percent.format(acc)}%
          </span>
        )}
      </div>
    );
  };

  const graph = review && (
    <EvalGraph
      positions={review.positions}
      moves={review.moves}
      current={ply}
      onSelect={setPly}
      label={t('review.graph')}
      describe={(at) => {
        if (at === 0) return t('graph.start');
        const move = review.moves[at - 1];
        return `${t('graph.value', { n: moveNumberOf(parsed.startFen, at).number, move: san(move.san) })}, ${t(`class.${move.class}`)}`;
      }}
    />
  );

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
    <div className="play play--revisao">
      <section className="play__stage">
        {side(other(bottom))}
        <div className={`play__board${review ? ' play__board--bar' : ''}`}>
          {review && <EvalBar value={evaluation} orientation={bottom} />}
          <Board
            fen={retryChess?.fen() ?? step?.fen ?? (view === 'answer' && fenBefore ? fenBefore : position.fen)}
            orientation={bottom}
            turn={(retryChess?.turn() as Side | undefined) ?? (step ? (step.fen.split(' ')[1] as Side) : view === 'answer' ? other(position.turn) : position.turn)}
            lastMove={retry || view === 'answer' ? undefined : (step?.move ?? position.lastMove)}
            check={retryChess?.inCheck() ?? (step ? step.check : view === 'answer' ? false : position.check)}
            mate={step?.mate}
            coordinates={settings.coordinates}
            shapes={retry ? [] : shapes}
            badge={retry || view !== null ? null : badge}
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
        <Link className="backlink" to={gamesPath()}>
          ‹ {t('viewer.back')}
        </Link>
        <h1 className="revisao__titulo">{t('review.title')}</h1>
        <div className="result result--compact">
          <Gear />
          <h2 className="result__headline">
            {resultLabel(game.result)} <span className="result__summary">{summary}</span>
          </h2>
          <p className="result__reason">
            {gameDate(game, lang)}
            {review?.opening ? `, ${tx(review.opening.name)}` : game.event && game.source === 'import' ? `, ${game.event}` : ''}
          </p>
        </div>

        {!review && !analyzing && !waiting && (
          <div className="callout">
            <p role={queue.failed[game.id] ? 'alert' : undefined}>{t(queue.failed[game.id] ? 'review.failed' : 'review.notAnalyzed')}</p>
            <button type="button" className="btn btn--primary" onClick={() => analysisQueue.enqueue([game.id], QUICK_DEPTH)}>
              {t(queue.failed[game.id] ? 'retry.again' : 'review.analyze')}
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
            <button type="button" className="btn btn--quiet" onClick={() => analysisQueue.cancel(game.id)}>
              {t('review.cancel')}
            </button>
          </div>
        )}

        {review && analysis && (
          <>
            <div className={`movecard${mood}`}>
              <CoachFace mouth={null} />
              <div className="movecard__balao" aria-live="polite">
              {!currentMove ? (
                <p className="movecard__head">
                  <strong>{t('review.start')}</strong>
                </p>
              ) : step ? (
                <>
                  <p className="movecard__head">
                    <strong>{t('review.punishTitle', { move: san(currentMove.san) })}</strong>
                  </p>
                  <p>{t('review.punishStep', { at: view as number, total: punish.length, move: san(step.san) })}</p>
                </>
              ) : retry ? (
                <>
                  <p className="movecard__head">
                    <strong>{t(`retry.${retry.state}`, { move: san(retry.san ?? '') })}</strong>
                  </p>
                  {retry.counted && <p className="movecard__line">{t('retry.counted')}</p>}
                </>
              ) : (
                <>
                  <p className="movecard__head">
                    <span className={`tag tag--${currentMove.class}`}>
                      <ClassIcon kind={currentMove.class} /> {t(`class.${currentMove.class}`)}
                    </span>
                    <strong>
                      {moveNumber(currentMove.ply)} {san(currentMove.san)}
                    </strong>
                    {evaluation && <span className="movecard__nota">{formatEval(evaluation)}</span>}
                  </p>
                  <p>{reason}</p>
                  {!searching && better && (
                    <p className="movecard__best">
                      {t('review.answer', { best: san(currentMove.bestSan!), played: san(currentMove.san) })}
                    </p>
                  )}
                  {view === null && punish.length > 0 && (
                    <button type="button" className="linkbtn movecard__ver" onClick={() => setView(1)}>
                      {t('review.punish')}
                    </button>
                  )}
                </>
              )}
              {!retry && arrows.length > 0 && (
                <ul className="legenda">
                  {arrows.map(({ brush, label }) => (
                    <li key={label} className={`legenda__${brush}`}>
                      {t(`review.legend.${label}`)}
                    </li>
                  ))}
                </ul>
              )}
              </div>
            </div>
          </>
        )}

        {/* a partida inteira num olhar, quando a tela tem altura para isso */}
        <div className="revisao__grafico">{graph}</div>
        {sheet && <div className="painel__fundo" onClick={() => setSheet(false)} />}
        <div id="revisao-folha" className={`painel__folha${sheet ? ' painel__folha--aberta' : ''}`}>
        <div className="painel__topo">
          <p>
            <strong>{summary}</strong>
            {review?.opening && <span>{tx(review.opening.name)}</span>}
          </p>
          <button type="button" className="btn btn--quiet" onClick={() => setSheet(false)}>
            {t('painel.close')}
          </button>
        </div>
        {/* Falta saber: pergunta à vista. Já respondido: fica no menu, para corrigir. */}
        {!game.userColor && sideChooser}
        {graph}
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
                    <details className="detalhes">
                      <summary>{t('review.details')}</summary>
                      {pvSan.length > 0 && (
                        <p className="movecard__line">
                          {t('review.line')} {pvSan.map(san).join(' ')}
                        </p>
                      )}
                      <p className="movecard__line">{t('review.depth', { n: analysis.depth })}</p>
                    </details>
                  </>
                ),
              },
              { id: 'moves', label: t('moves.title'), content: <MoveList moves={sans} current={ply} onSelect={setPly} marks={review?.moves.map((m) => m.class)} startPly={pliesBefore(parsed.startFen)} /> },
              { id: 'coach', label: t('coach.title'), content: <CoachPanel game={game} parsed={parsed} analysis={analysis} review={review} ply={ply} /> },
            ]}
          />
        ) : (
          <MoveList moves={sans} current={ply} onSelect={setPly} marks={review?.moves.map((m) => m.class)} startPly={pliesBefore(parsed.startFen)} />
        )}

        {confirmingDelete ? (
          <div className="actions actions--confirm">
            <p>{t('games.deleteQuestion')}</p>
            <button
              type="button"
              className="btn btn--danger"
              onClick={async () => {
                await deleteGame(game.id);
                navigate(gamesPath());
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
            <button type="button" className="btn" onClick={() => navigate('/analise', { state: { startFen: parsed.startFen, moves: sans, lines: studyFromPgn(game.pgn).lines, cursor: ply, side: bottom, gameId: game.id } satisfies AnalysisRequest })}>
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
                {t(copied === 'failed' ? 'copy.failed' : copied ? 'viewer.copied' : 'viewer.copy')}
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
        </div>

        {/* Os lances e os botões, sempre no pé. No celular os lances ficam numa linha só. */}
        <div className="revisao__lances">
          <button type="button" className="btn" onClick={() => setPly(Math.max(0, ply - 1))} disabled={ply === 0} aria-label={t('viewer.prev')}>
            ‹
          </button>
          <MoveList moves={sans} current={ply} onSelect={setPly} marks={review?.moves.map((m) => m.class)} startPly={pliesBefore(parsed.startFen)} />
          <button type="button" className="btn" onClick={() => setPly(Math.min(total, ply + 1))} disabled={ply === total} aria-label={t('viewer.next')}>
            ›
          </button>
        </div>
        <div className="revisao__barra">
          {step ? (
            <>
              <button type="button" className="btn" onClick={() => setView((view as number) - 1)} disabled={view === 1} aria-label={t('viewer.prev')}>
                ‹
              </button>
              <button type="button" className="btn" onClick={() => setView((view as number) + 1)} disabled={view === punish.length} aria-label={t('viewer.next')}>
                ›
              </button>
              <button type="button" className="btn btn--primary" onClick={() => setView(null)}>
                {t('review.punishBack')}
              </button>
            </>
          ) : retry ? (
            <>
              <button type="button" className="btn" onClick={() => setRetry(null)}>
                {t('retry.back')}
              </button>
              {solving ? (
                <button type="button" className="btn" onClick={showAnswer}>
                  {t('learn.showAnswer')}
                </button>
              ) : (
                barButton
              )}
            </>
          ) : (
            <>
              <button type="button" className="btn revisao__icone" aria-expanded={sheet} aria-controls="revisao-folha" onClick={() => setSheet(true)}>
                {ICONS.more}
                {t('actions.more')}
              </button>
              {review && (
                <>
                  <button type="button" className="btn revisao__icone" aria-pressed={view === 'answer'} disabled={!better} onClick={() => (view === 'answer' ? setView(null) : showAnswer())}>
                    {ICONS.best}
                    {t('review.best')}
                  </button>
                  <button type="button" className="btn revisao__icone" disabled={!errors.includes(ply)} onClick={() => (setView(null), setRetry({ ply, state: 'solving' }))}>
                    {ICONS.retry}
                    {t('review.try')}
                  </button>
                  {barButton}
                </>
              )}
            </>
          )}
        </div>
      </aside>
    </div>
  );
}
