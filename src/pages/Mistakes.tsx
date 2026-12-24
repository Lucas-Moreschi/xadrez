import { useEffect, useMemo, useRef, useState } from 'react';
import { Chess } from 'chess.js';
import { Link } from 'react-router-dom';
import { candidateWin } from '../bots/brain';
import { Board, type BoardShape, type MoveVerdict } from '../components/Board';
import { MoveBar } from '../components/MoveBar';
import { PromotionPicker } from '../components/PromotionPicker';
import type { Side } from '../chess/clock';
import { destsOf, isPromotion } from '../chess/game';
import { getEngine } from '../engine/uci';
import { useI18n } from '../i18n';
import { logActivity } from '../progress/day';
import { useInsights } from '../progress/insights';
import { pendingMistakes, type MistakeRecord } from '../progress/plan';
import { playSound } from '../sound';
import { listData, updateData } from '../storage/data';
import { useSettings } from '../storage/settings';

/** Quanto um lance pode perder, em pontos de chance de vitória, e ainda contar como bom. */
const TOLERANCE = 4;
const DEPTH = 12;

async function winAfter(fen: string, signal: AbortSignal): Promise<number | null> {
  const result = await getEngine('play').search(fen, { depth: DEPTH, multipv: 1 }, signal);
  const line = result?.lines[0];
  return line ? candidateWin(line) : null;
}

/** "Seus erros": as posições das suas partidas em que você errou feio, para achar agora o lance certo. */
export default function MistakesPage() {
  const { t, san: showSan, count } = useI18n();
  const { settings } = useSettings();
  const insights = useInsights();
  const [records, setRecords] = useState<Map<string, MistakeRecord> | null>(null);
  const [skipped, setSkipped] = useState<ReadonlySet<string>>(new Set());
  const [state, setState] = useState<'solving' | 'checking' | 'right' | 'good' | 'wrong'>('solving');
  const [note, setNote] = useState<'same' | 'worse' | null>(null);
  const [played, setPlayed] = useState<string | null>(null);
  const [syncKey, setSyncKey] = useState(0);
  const [promotion, setPromotion] = useState<{ from: string; to: string } | null>(null);
  const [verdict, setVerdict] = useState<MoveVerdict | null>(null);
  const clean = useRef(true);

  useEffect(() => {
    void listData<MistakeRecord>('train').then((rows) => setRecords(new Map(rows.filter(([key]) => key.startsWith('mistake:')).map(([key, value]) => [key.slice(8), value]))));
  }, []);

  const queue = useMemo(() => (records ? pendingMistakes(insights, records).filter((mistake) => !skipped.has(mistake.id)) : []), [insights, records, skipped]);
  const mistake = queue[0];

  // A avaliação do melhor lance, para comparar com o que o jogador tentar.
  const best = useRef<Promise<number | null> | null>(null);
  const abort = useRef<AbortController | null>(null);
  useEffect(() => {
    abort.current?.abort();
    if (!mistake) return;
    const controller = new AbortController();
    abort.current = controller;
    best.current = winAfter(mistake.fen, controller.signal).catch(() => null);
    clean.current = true;
    setState('solving');
    setNote(null);
    setPlayed(null);
    setVerdict(null);
    return () => controller.abort();
  }, [mistake?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const chess = useMemo(() => {
    const position = new Chess(mistake?.fen);
    if (played) position.move(played);
    return position;
  }, [mistake, played]);
  const dests = useMemo(() => destsOf(chess), [chess]);

  if (!insights || !records) return <div className="page" />;

  if (!mistake) {
    const none = insights.mistakes.length === 0;
    return (
      <div className="page page--narrow">
        <Link className="backlink" to="/treinar">
          ‹ {t('nav.train')}
        </Link>
        <header className="page__header">
          <h1 className="page__title">{t('mistakes.title')}</h1>
        </header>
        <p className="lede">{t(none ? (insights.analyzed === 0 ? 'mistakes.needAnalysis' : 'mistakes.none') : 'mistakes.allDone')}</p>
        <div className="actions">
          <Link className="btn btn--primary btn--large" to={none ? '/partidas' : '/treinar/problemas'}>
            {t(none ? 'mistakes.goGames' : 'train.solveNew')}
          </Link>
        </div>
      </div>
    );
  }

  const side = mistake.side;
  const over = state === 'right' || state === 'good' || state === 'wrong';

  const finish = (result: 'right' | 'good' | 'wrong') => {
    setState(result);
    const solved = result !== 'wrong' && clean.current;
    void updateData<MistakeRecord>('train', `mistake:${mistake.id}`, { solved: 0, tries: 0, at: 0 }, (old) => ({
      solved: old.solved + (solved ? 1 : 0),
      tries: old.tries + 1,
      at: Date.now(),
    }));
    void logActivity('mistakes');
  };

  const tryMove = async (from: string, to: string, promo?: string) => {
    const test = new Chess(mistake.fen);
    let san: string;
    try {
      san = test.move({ from, to, promotion: promo }).san;
    } catch {
      return setSyncKey((key) => key + 1);
    }
    setVerdict(null);
    if (settings.sound) playSound(san.includes('x') ? 'capture' : 'move');
    if (from + to + (promo ?? '') === mistake.bestUci) {
      setPlayed(san);
      setVerdict({ at: to, ok: true });
      return finish('right');
    }
    if (san === mistake.played) {
      clean.current = false;
      setNote('same');
      setVerdict({ at: to, ok: false });
      return setSyncKey((key) => key + 1);
    }
    // Outro lance: o motor diz se ele também é bom.
    setPlayed(san);
    setState('checking');
    const controller = abort.current!;
    try {
      const [bestWin, theirs] = await Promise.all([best.current, test.isCheckmate() ? Promise.resolve(0) : winAfter(test.fen(), controller.signal)]);
      if (controller.signal.aborted) return;
      const mine = theirs === null ? null : 100 - theirs;
      if (bestWin !== null && mine !== null && bestWin - mine <= TOLERANCE) {
        setVerdict({ at: to, ok: true });
        return finish('good');
      }
    } catch {
      // sem motor: vale só o lance exato
    }
    clean.current = false;
    setPlayed(null);
    setSyncKey((key) => key + 1);
    setNote('worse');
    setVerdict({ at: to, ok: false });
    setState('solving');
  };

  const giveUp = () => {
    setVerdict(null);
    clean.current = false;
    setPlayed(null);
    setSyncKey((key) => key + 1);
    finish('wrong');
  };

  const shapes: BoardShape[] = over && state !== 'right' ? [{ at: mistake.bestUci.slice(0, 4), brush: 'green' }] : [];
  const moveNumber = `${Math.ceil(mistake.ply / 2)}${side === 'w' ? '.' : '...'}`;

  return (
    <div className="play lesson">
      <section className="play__stage">
        <div className="play__board">
          <Board
            key={mistake.id}
            intro={side}
            verdict={verdict}
            fen={chess.fen()}
            orientation={side}
            turn={chess.turn() as Side}
            movable={state === 'solving' ? side : undefined}
            dests={dests}
            check={chess.inCheck()}
            coordinates={settings.coordinates}
            syncKey={syncKey}
            shapes={shapes}
            onMove={(from, to) => (isPromotion(chess, from, to) ? setPromotion({ from, to }) : void tryMove(from, to))}
          />
          {promotion && (
            <PromotionPicker
              side={side}
              onCancel={() => {
                setPromotion(null);
                setSyncKey((key) => key + 1);
              }}
              onPick={(piece) => {
                const { from, to } = promotion;
                setPromotion(null);
                void tryMove(from, to, piece);
              }}
            />
          )}
        </div>
        <MoveBar
          task={over ? undefined : t('mistakes.find', { move: `${moveNumber} ${showSan(mistake.played)}`, loss: Math.round(mistake.loss) })}
          side={side}
          kind={state === 'right' || state === 'good' ? 'right' : state === 'wrong' ? 'info' : state === 'solving' && note ? 'wrong' : undefined}
          title={state === 'wrong' ? t('mistakes.answer', { move: showSan(mistake.bestSan) }) : undefined}
          actions={
            over ? (
              <>
                <button type="button" className="btn btn--primary btn--large" onClick={() => setSkipped((set) => new Set(set).add(mistake.id))}>
                  {t('mistakes.next')}
                </button>
                <Link className="btn" to={`/partidas/${mistake.gameId}`}>
                  {t('mistakes.seeGame')}
                </Link>
              </>
            ) : (
              <button type="button" className="btn" onClick={giveUp} disabled={state === 'checking'}>
                {t('learn.showAnswer')}
              </button>
            )
          }
        >
          {state === 'solving' && t(note === 'same' ? 'mistakes.same' : note ? 'mistakes.worse' : 'bar.best')}
          {state === 'checking' && t('mistakes.checking')}
          {(state === 'right' || state === 'good') && t(`mistakes.${state}`, { move: showSan(mistake.bestSan) })}
        </MoveBar>
      </section>
      <aside className="panel lesson__panel">
        <header className="lesson__head">
          <Link className="backlink" to="/treinar">
            ‹ {t('nav.train')}
          </Link>
          <p className="lesson__title">{t('mistakes.title')}</p>
          <p className="lesson__progress">{count('plan.mistakesLeft', queue.length)}</p>
        </header>

        <p className="lesson__text lesson__text--task">{t('mistakes.find', { move: `${moveNumber} ${showSan(mistake.played)}`, loss: Math.round(mistake.loss) })}</p>
      </aside>
    </div>
  );
}
