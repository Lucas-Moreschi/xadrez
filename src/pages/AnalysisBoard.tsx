import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Chess, validateFen } from 'chess.js';
import { formatEval, lineToEval } from '../analysis/score';
import { dropLine, forkOf, loadStudy, newStudy, openLine, playInStudy, previousStudy, saveStudy, setAside, START, studyFromPgn, studyPgn, type Study } from '../analysis/study';
import { Board, type BoardShape } from '../components/Board';
import { EvalBar } from '../components/EvalBar';
import { ExplorerPanel } from '../components/ExplorerPanel';
import { Gear } from '../components/Gear';
import { More } from '../components/More';
import { MoveList } from '../components/MoveList';
import { TablebasePanel } from '../components/TablebasePanel';
import { PromotionPicker } from '../components/PromotionPicker';
import type { Side } from '../chess/clock';
import { destsOf, isPromotion, other, uciToMove } from '../chess/game';
import { identifyOpening } from '../chess/openings';
import { pgnDate } from '../chess/pgn';
import { canAnalyze, pliesBefore, positionProblem } from '../chess/position';
import { getEngine, type EngineLine } from '../engine/uci';
import { useI18n } from '../i18n';
import { playMove } from '../sound';
import { saveGame } from '../storage/games';
import { useSettings } from '../storage/settings';
import { inTable } from '../train/tablebase';
import { pvToSan } from './GameViewer';

const MAX_DEPTH = 22;

/** O que outra tela manda para cá. */
export interface AnalysisRequest {
  startFen?: string;
  moves?: string[];
  /** todos os caminhos, quando há mais de um (o primeiro são os `moves`) */
  lines?: string[][];
  /** em que lance abrir; sem isso, no último */
  cursor?: number;
  side?: Side;
  /** partida de onde veio, para poder voltar a ela */
  gameId?: string;
  explore?: boolean;
}

function build(startFen: string, moves: readonly string[], cursor: number) {
  const chess = new Chess(startFen);
  const fens: string[] = [];
  let last: [string, string] | undefined;
  for (let i = 0; i < cursor; i++) {
    const move = chess.move(moves[i]);
    last = [move.from, move.to];
    fens.push(chess.fen());
  }
  return { chess, last, fens };
}

/** Tabuleiro livre: mova as peças dos dois lados e veja o que o motor acha, com várias linhas. */
export function AnalysisBoard() {
  const { t, san, tx } = useI18n();
  const { settings } = useSettings();
  const location = useLocation();
  const navigate = useNavigate();
  const initial = (location.state ?? null) as AnalysisRequest | null;

  // Sem pedido de outra tela, a análise continua de onde parou. Com um, a que estava aberta fica guardada.
  const [study, setStudy] = useState<Study>(() => {
    const saved = loadStudy();
    if (!initial?.startFen && !initial?.moves) return saved ?? newStudy();
    const moves = initial.moves ?? [];
    return newStudy({ startFen: initial.startFen ?? START, lines: initial.lines ?? [moves], cursor: initial.cursor ?? moves.length, side: initial.side ?? 'w', gameId: initial.gameId });
  });
  const line = useMemo(() => ({ startFen: study.startFen, moves: study.lines[study.active], cursor: study.cursor }), [study]);
  const [previousOne, setPreviousOne] = useState(previousStudy);
  /** a análise que já foi salva, para o botão não guardar a mesma duas vezes */
  const [saved, setSaved] = useState<{ id: string; what: string } | null>(null);
  const what = useMemo(() => JSON.stringify([study.startFen, study.lines]), [study]);
  const savedId = saved?.what === what ? saved.id : null;
  useEffect(() => {
    if (!initial) return;
    if (initial.startFen || initial.moves) {
      setAside(loadStudy());
      setPreviousOne(previousStudy());
    }
    // O pedido vale uma vez só: recarregar a página não pode apagar o que foi feito depois.
    navigate('/analise', { replace: true, state: null });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => saveStudy(study), [study]);
  /** Troca a análise inteira e guarda a atual, para poder voltar. */
  const replaceStudy = (next: Study) => {
    setAside(study);
    setPreviousOne(previousStudy());
    setStudy(next);
  };
  const [engineOn, setEngineOn] = useState(!initial?.explore);
  const [exploring, setExploring] = useState(Boolean(initial?.explore));
  const [multipv, setMultipv] = useState(3);
  const [lines, setLines] = useState<EngineLine[]>([]);
  const [depth, setDepth] = useState(0);
  const [promotion, setPromotion] = useState<{ from: string; to: string } | null>(null);
  const [syncKey, setSyncKey] = useState(0);
  const [loading, setLoading] = useState(false);
  const [loadText, setLoadText] = useState('');
  const [loadError, setLoadError] = useState<'board.loadError' | 'board.impossible' | null>(null);
  const [copied, setCopied] = useState<'fen' | 'pgn' | 'failed' | null>(null);
  /** o motor falhou; mudar o número tenta de novo */
  const [attempt, setAttempt] = useState(0);
  const [engineFailed, setEngineFailed] = useState(false);

  const { chess, last, fens } = useMemo(() => build(line.startFen, line.moves, line.cursor), [line]);
  const fen = chess.fen();
  const turn = chess.turn() as Side;
  // Só trava quando não há mais o que jogar. Repetição e 50 lances viram aviso: a partida analisada pode ter seguido.
  const over = chess.isCheckmate() || chess.isStalemate() || chess.isInsufficientMaterial();
  const startPly = pliesBefore(line.startFen);

  const heard = useRef(fen);
  useEffect(() => {
    if (heard.current === fen) return;
    heard.current = fen;
    if (settings.sound && line.cursor > 0) playMove(line.moves[line.cursor - 1]);
  }, [fen, line, settings.sound]);

  // Motor ao vivo: recomeça a cada posição nova e vai aprofundando.
  useEffect(() => {
    setLines([]);
    setDepth(0);
    setEngineFailed(false);
    if (!engineOn || over) return;
    const controller = new AbortController();
    let frame = 0;
    let latest: { lines: EngineLine[]; depth: number } | null = null;
    getEngine('analysis')
      .search(
        fen,
        {
          depth: MAX_DEPTH,
          multipv,
          onUpdate: (found, d) => {
            // só mostra quando todas as linhas chegaram à mesma profundidade, para a lista não ficar piscando
            if (found.length === 0 || found.some((l) => l.depth !== found[0].depth)) return;
            latest = { lines: found, depth: d };
            if (!frame) {
              frame = requestAnimationFrame(() => {
                frame = 0;
                if (latest && !controller.signal.aborted) {
                  setLines(latest.lines);
                  setDepth(latest.depth);
                }
              });
            }
          },
        },
        controller.signal,
      )
      .catch(() => !controller.signal.aborted && setEngineFailed(true));
    return () => {
      controller.abort();
      if (frame) cancelAnimationFrame(frame);
    };
  }, [fen, engineOn, multipv, over, attempt]);

  const play = useCallback(
    (from: string, to: string, promo?: string) => {
      setStudy((current) => playInStudy(current, { from, to, promotion: promo }));
    },
    [],
  );

  const onBoardMove = useCallback(
    (from: string, to: string) => {
      if (isPromotion(chess, from, to)) setPromotion({ from, to });
      else play(from, to);
    },
    [chess, play],
  );

  const go = useCallback((cursor: number) => {
    setStudy((current) => ({ ...current, cursor: Math.max(0, Math.min(current.lines[current.active].length, cursor)) }));
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.target instanceof HTMLElement && /^(INPUT|TEXTAREA|SELECT)$/.test(event.target.tagName)) return;
      if (event.key === 'ArrowLeft') setStudy((c) => ({ ...c, cursor: Math.max(0, c.cursor - 1) }));
      else if (event.key === 'ArrowRight') setStudy((c) => ({ ...c, cursor: Math.min(c.lines[c.active].length, c.cursor + 1) }));
      else return;
      event.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const load = () => {
    const text = loadText.trim();
    if (validateFen(text).ok) {
      if (!canAnalyze(text)) return setLoadError('board.impossible');
      const position = new Chess(text);
      replaceStudy(newStudy({ startFen: position.fen(), side: position.turn() }));
    } else {
      try {
        const found = studyFromPgn(text);
        replaceStudy(newStudy({ ...found, cursor: found.lines[0].length }));
      } catch {
        return setLoadError('board.loadError');
      }
    }
    setLoadError(null);
    setLoadText('');
    setLoading(false);
  };

  const copy = async (kind: 'fen' | 'pgn') => {
    const done = await navigator.clipboard.writeText(kind === 'fen' ? fen : studyPgn(study)).then(
      () => kind,
      () => 'failed' as const,
    );
    setCopied(done);
    window.setTimeout(() => setCopied(null), 2000);
  };

  // Vai para a lista de partidas com todos os caminhos: o principal são os lances da partida, os outros vão entre parênteses.
  const save = async () => {
    const now = Date.now();
    const date = pgnDate(now);
    const [white, black] = [t('side.w'), t('side.b')];
    const pgn = studyPgn(study, { Event: t('board.title'), Date: date, White: white, Black: black, Result: '*' });
    const id = `import-${now}-0`;
    setSaved({ id, what });
    await saveGame({ id, createdAt: now, source: 'import', white, black, result: '*', pgn, plies: study.lines[0].length, date, event: t('board.title') }).catch(() => setSaved(null));
  };
  const forkLabel = (index: number) => {
    const at = forkOf(study, index);
    const absolute = startPly + at;
    return `${Math.floor(absolute / 2) + 1}${absolute % 2 === 0 ? '.' : '…'} ${san(study.lines[index][at] ?? '')}`;
  };

  const playSan = (move: string) => {
    const made = new Chess(fen).move(move);
    play(made.from, made.to, made.promotion);
  };
  const previous = line.cursor > 0 ? { fen: fens[line.cursor - 2] ?? line.startFen, san: line.moves[line.cursor - 1] } : null;

  const bottom = study.side;
  const best = lines[0];
  const evaluation = best ? lineToEval(best, turn) : null;
  const shapes = useMemo<BoardShape[]>(
    () =>
      lines.slice(0, 3).map((l, index) => ({ at: l.move, brush: index === 0 ? ('green' as const) : ('blue' as const) })),
    [lines],
  );
  const dests = useMemo(() => destsOf(chess), [chess]);
  const opening = line.startFen === START ? identifyOpening(fens) : null;

  const status = chess.isCheckmate()
    ? t('board.checkmate')
    : chess.isStalemate()
      ? t('board.stalemate')
      : over
        ? t('board.insufficient')
        : chess.isThreefoldRepetition()
          ? t('board.repeated')
          : chess.isDrawByFiftyMoves()
            ? t('board.fifty')
            : null;

  return (
    <div className="play play--analise">
      <section className="play__stage">
        <div className="strip">
          <span className={`strip__dot strip__dot--${other(bottom)}`} aria-hidden="true" />
          <span className="strip__name">{t(`side.${other(bottom)}`)}</span>
        </div>
        <div className="play__board play__board--bar">
          <EvalBar value={evaluation} orientation={bottom} />
          <Board
            fen={fen}
            orientation={bottom}
            turn={turn}
            movable={over ? undefined : 'both'}
            dests={dests}
            lastMove={last}
            check={chess.inCheck()}
            coordinates={settings.coordinates}
            syncKey={syncKey}
            shapes={engineOn ? shapes : undefined}
            onMove={onBoardMove}
          />
          {promotion && (
            <PromotionPicker
              side={turn}
              onCancel={() => {
                setPromotion(null);
                setSyncKey((key) => key + 1);
              }}
              onPick={(piece) => {
                setPromotion(null);
                play(promotion.from, promotion.to, piece);
              }}
            />
          )}
        </div>
        <div className="strip">
          <span className={`strip__dot strip__dot--${bottom}`} aria-hidden="true" />
          <span className="strip__name">{t(`side.${bottom}`)}</span>
        </div>
      </section>

      <aside className="panel">
        {study.gameId && (
          <Link className="backlink" to={`/partidas/${study.gameId}`} state={study.active === 0 ? { ply: study.cursor } : undefined}>
            ‹ {t('board.backToGame')}
          </Link>
        )}
        <div className="panel__topo">
          <h1 className="panel__title">{t('board.title')}</h1>
          <Gear />
        </div>
        {opening && <p className="fineprint">{tx(opening.opening.name)}</p>}

        <div className="engine">
          <div className="engine__head">
            <label className="switch">
              <input type="checkbox" checked={engineOn} onChange={(event) => setEngineOn(event.target.checked)} />
              <span>{t('board.engine')}</span>
            </label>
            {engineOn && !over && (
              <span className="engine__depth">{engineFailed ? '' : depth > 0 ? t('review.depth', { n: depth }) : t('board.thinking')}</span>
            )}
            {engineOn && (
              <label className="engine__lines">
                {t('board.lines')}
                <select value={multipv} onChange={(event) => setMultipv(Number(event.target.value))}>
                  {[1, 2, 3, 4, 5].map((n) => (
                    <option key={n} value={n}>
                      {n}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>
          {status && <p className="engine__status">{status}</p>}
          {engineOn && engineFailed && (
            <div className="recado__erro" role="alert">
              <p>{t('board.engineFailed')}</p>
              <button type="button" className="btn" onClick={() => setAttempt(attempt + 1)}>
                {t('retry.again')}
              </button>
            </div>
          )}
          {engineOn && !over && (
            <ol className="engine__list">
              {lines.map((l) => {
                const ev = lineToEval(l, turn);
                const moves = pvToSan(fen, l.pv, 10);
                return (
                  <li key={l.move}>
                    <button
                      type="button"
                      className="engine__line"
                      onClick={() => {
                        const move = uciToMove(l.move);
                        play(move.from, move.to, move.promotion);
                      }}
                    >
                      <span className={`engine__eval engine__eval--${ev.cp >= 0 ? 'w' : 'b'}`}>{formatEval(ev)}</span>
                      <span className="engine__moves">{moves.map(san).join(' ')}</span>
                    </button>
                  </li>
                );
              })}
            </ol>
          )}
        </div>

        {inTable(fen) && (
          <TablebasePanel fen={fen} previous={previous} over={over} onPlay={playSan} />
        )}

        <div className="engine">
          <label className="switch">
            <input type="checkbox" checked={exploring} onChange={(event) => setExploring(event.target.checked)} />
            <span>{t('explore.title')}</span>
          </label>
          {exploring && !over && (
            <ExplorerPanel
              fen={fen}
              moves={line.startFen === START ? line.moves.slice(0, line.cursor) : null}
              orientation={bottom}
              onPlay={playSan}
            />
          )}
        </div>

        {study.lines.length > 1 && (
          <fieldset className="field">
            <legend>{t('board.paths')}</legend>
            <div className="timegrid__options">
              {study.lines.map((_, index) => (
                <label key={index} className="chip">
                  <input type="radio" name="path" checked={index === study.active} onChange={() => setStudy(openLine(study, index))} />
                  <span>{index === 0 ? t('board.mainPath') : forkLabel(index)}</span>
                </label>
              ))}
              <button type="button" className="linkbtn" onClick={() => setStudy(dropLine(study, study.active))}>
                {t('board.dropPath')}
              </button>
            </div>
          </fieldset>
        )}
        <MoveList moves={line.moves} current={line.cursor} onSelect={go} startPly={startPly} />
        {savedId && (
          <p className="notice" role="status">
            {t('board.saved')} <Link to={`/partidas/${savedId}`}>{t('board.openSaved')}</Link>
          </p>
        )}

        <div className="stepper">
          <button type="button" className="btn" onClick={() => go(0)} disabled={line.cursor === 0} aria-label={t('viewer.first')}>
            «
          </button>
          <button type="button" className="btn" onClick={() => go(line.cursor - 1)} disabled={line.cursor === 0} aria-label={t('viewer.prev')}>
            ‹
          </button>
          <button
            type="button"
            className="btn"
            onClick={() => go(line.cursor + 1)}
            disabled={line.cursor === line.moves.length}
            aria-label={t('viewer.next')}
          >
            ›
          </button>
          <button
            type="button"
            className="btn"
            onClick={() => go(line.moves.length)}
            disabled={line.cursor === line.moves.length}
            aria-label={t('viewer.last')}
          >
            »
          </button>
        </div>

        {loading ? (
          <form
            className="import"
            onSubmit={(event) => {
              event.preventDefault();
              load();
            }}
          >
            <label htmlFor="board-load">{t('board.loadHelp')}</label>
            <textarea
              id="board-load"
              rows={4}
              value={loadText}
              onChange={(event) => setLoadText(event.target.value)}
              spellCheck={false}
            />
            {loadError && (
              <p className="notice notice--error" role="alert">
                {t(loadError)}
              </p>
            )}
            <div className="import__actions">
              <button type="submit" className="btn btn--primary" disabled={loadText.trim() === ''}>
                {t('board.loadDo')}
              </button>
              <button type="button" className="btn btn--quiet" onClick={() => setLoading(false)}>
                {t('games.importCancel')}
              </button>
            </div>
          </form>
        ) : (
          <div className="actions">
            <button type="button" className="btn" onClick={() => setStudy({ ...study, side: other(study.side) })}>
              {t('play.flip')}
            </button>
            <button type="button" className="btn" onClick={() => replaceStudy(newStudy({ side: study.side }))}>
              {t('board.reset')}
            </button>
            <More label={t('actions.more')}>
              {positionProblem(fen) === null && (
                <button type="button" className="btn" onClick={() => navigate('/jogar', { state: { fen } })}>
                  {t('board.playFromHere')}
                </button>
              )}
              {previousOne && (
                <button type="button" className="btn" onClick={() => replaceStudy(previousOne)}>
                  {t('board.previous')}
                </button>
              )}
              <button type="button" className="btn" onClick={() => void save()} disabled={study.lines[0].length === 0 || savedId !== null}>
                {t('board.save')}
              </button>
              <button type="button" className="btn" onClick={() => setLoading(true)}>
                {t('board.load')}
              </button>
              <button type="button" className="btn" onClick={() => copy('fen')}>
                {t(copied === 'failed' ? 'copy.failed' : copied === 'fen' ? 'board.copied' : 'board.copyFen')}
              </button>
              <button type="button" className="btn" onClick={() => copy('pgn')} disabled={study.lines[0].length === 0}>
                {t(copied === 'failed' ? 'copy.failed' : copied === 'pgn' ? 'board.copied' : 'board.copyPgn')}
              </button>
            </More>
          </div>
        )}
      </aside>
    </div>
  );
}
