import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Chess } from 'chess.js';
import { formatEval, lineToEval } from '../analysis/score';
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
import { parsePgn } from '../chess/pgn';
import { getEngine, type EngineLine } from '../engine/uci';
import { useI18n } from '../i18n';
import { playMove } from '../sound';
import { useSettings } from '../storage/settings';
import { inTable } from '../train/tablebase';
import { pvToSan } from './GameViewer';

const START = new Chess().fen();
const MAX_DEPTH = 22;

interface Line {
  /** posição inicial e lances (SAN) da linha em estudo */
  startFen: string;
  moves: string[];
  /** quantos lances da linha estão no tabuleiro */
  cursor: number;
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
  const initial = (location.state ?? null) as { startFen?: string; moves?: string[]; explore?: boolean } | null;

  const [line, setLine] = useState<Line>(() => ({
    startFen: initial?.startFen ?? START,
    moves: initial?.moves ?? [],
    cursor: initial?.moves?.length ?? 0,
  }));
  const [flipped, setFlipped] = useState(false);
  const [engineOn, setEngineOn] = useState(!initial?.explore);
  const [exploring, setExploring] = useState(Boolean(initial?.explore));
  const [multipv, setMultipv] = useState(3);
  const [lines, setLines] = useState<EngineLine[]>([]);
  const [depth, setDepth] = useState(0);
  const [promotion, setPromotion] = useState<{ from: string; to: string } | null>(null);
  const [syncKey, setSyncKey] = useState(0);
  const [loading, setLoading] = useState(false);
  const [loadText, setLoadText] = useState('');
  const [loadError, setLoadError] = useState(false);
  const [copied, setCopied] = useState<'fen' | 'pgn' | null>(null);

  const { chess, last, fens } = useMemo(() => build(line.startFen, line.moves, line.cursor), [line]);
  const fen = chess.fen();
  const turn = chess.turn() as Side;
  const over = chess.isGameOver();
  const startTurn: Side = line.startFen.split(' ')[1] === 'b' ? 'b' : 'w';
  const startPly = (Number(line.startFen.split(' ')[5] ?? 1) - 1) * 2 + (startTurn === 'b' ? 1 : 0);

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
      .catch(() => undefined);
    return () => {
      controller.abort();
      if (frame) cancelAnimationFrame(frame);
    };
  }, [fen, engineOn, multipv, over]);

  const play = useCallback(
    (from: string, to: string, promo?: string) => {
      setLine((current) => {
        const position = build(current.startFen, current.moves, current.cursor).chess;
        try {
          const move = position.move({ from, to, promotion: promo });
          // Jogar um lance no meio da linha descarta o que vinha depois, a não ser que seja o mesmo lance.
          if (current.moves[current.cursor] === move.san) return { ...current, cursor: current.cursor + 1 };
          return { ...current, moves: [...current.moves.slice(0, current.cursor), move.san], cursor: current.cursor + 1 };
        } catch {
          return current;
        }
      });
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
    setLine((current) => ({ ...current, cursor: Math.max(0, Math.min(current.moves.length, cursor)) }));
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.target instanceof HTMLElement && /^(INPUT|TEXTAREA|SELECT)$/.test(event.target.tagName)) return;
      if (event.key === 'ArrowLeft') setLine((c) => ({ ...c, cursor: Math.max(0, c.cursor - 1) }));
      else if (event.key === 'ArrowRight') setLine((c) => ({ ...c, cursor: Math.min(c.moves.length, c.cursor + 1) }));
      else return;
      event.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const load = () => {
    const text = loadText.trim();
    try {
      const position = new Chess(text);
      setLine({ startFen: position.fen(), moves: [], cursor: 0 });
    } catch {
      try {
        const parsed = parsePgn(text);
        setLine({ startFen: parsed.startFen, moves: parsed.moves.map((m) => m.san), cursor: parsed.moves.length });
      } catch {
        setLoadError(true);
        return;
      }
    }
    setLoadError(false);
    setLoadText('');
    setLoading(false);
  };

  const copy = async (what: 'fen' | 'pgn') => {
    let text = fen;
    if (what === 'pgn') {
      const game = line.startFen === START ? new Chess() : new Chess(line.startFen);
      for (const move of line.moves) game.move(move);
      text = game.pgn();
    }
    await navigator.clipboard.writeText(text);
    setCopied(what);
    window.setTimeout(() => setCopied(null), 2000);
  };

  const playSan = (move: string) => {
    const made = new Chess(fen).move(move);
    play(made.from, made.to, made.promotion);
  };
  const previous = line.cursor > 0 ? { fen: fens[line.cursor - 2] ?? line.startFen, san: line.moves[line.cursor - 1] } : null;

  const bottom: Side = flipped ? 'b' : 'w';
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
      : chess.isDraw()
        ? t('board.draw')
        : null;

  return (
    <div className="play">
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
              <span className="engine__depth">{depth > 0 ? t('review.depth', { n: depth }) : t('board.thinking')}</span>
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

        <MoveList moves={line.moves} current={line.cursor} onSelect={go} startPly={startPly} />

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
                {t('board.loadError')}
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
            <button type="button" className="btn" onClick={() => setFlipped((value) => !value)}>
              {t('play.flip')}
            </button>
            <button type="button" className="btn" onClick={() => setLine({ startFen: START, moves: [], cursor: 0 })}>
              {t('board.reset')}
            </button>
            <More label={t('actions.more')}>
              {!over && (
                <button type="button" className="btn" onClick={() => navigate('/jogar', { state: { fen } })}>
                  {t('board.playFromHere')}
                </button>
              )}
              <button type="button" className="btn" onClick={() => setLoading(true)}>
                {t('board.load')}
              </button>
              <button type="button" className="btn" onClick={() => copy('fen')}>
                {t(copied === 'fen' ? 'board.copied' : 'board.copyFen')}
              </button>
              <button type="button" className="btn" onClick={() => copy('pgn')} disabled={line.moves.length === 0}>
                {t(copied === 'pgn' ? 'board.copied' : 'board.copyPgn')}
              </button>
            </More>
          </div>
        )}
      </aside>
    </div>
  );
}
