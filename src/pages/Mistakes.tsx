import { useEffect, useMemo, useRef, useState } from 'react';
import { Chess } from 'chess.js';
import { Link, useSearchParams } from 'react-router-dom';
import { TOLERANCE, winAfter } from '../analysis/retry';
import { Board, type BoardShape, type MoveVerdict } from '../components/Board';
import { Loading } from '../components/Loading';
import { Painel } from '../components/Painel';
import { MoveBar } from '../components/MoveBar';
import { PromotionPicker } from '../components/PromotionPicker';
import { WhyButton, WhyText } from '../components/Why';
import type { Side } from '../chess/clock';
import { destsOf, isPromotion } from '../chess/game';
import { useI18n } from '../i18n';
import { logActivity } from '../progress/day';
import { useInsights } from '../progress/insights';
import { nextMistake, pendingMistakes, type MistakeRecord } from '../progress/plan';
import { playMove } from '../sound';
import { listData, updateData } from '../storage/data';
import { useSettings } from '../storage/settings';
import { useRefutation } from '../train/why';

/** "Erros das suas partidas": as posições em que você errou feio, para achar agora o lance certo. Com ?partida=, só os de uma. */
export default function MistakesPage() {
  const i18n = useI18n();
  const { t, san: showSan, count } = i18n;
  const gameId = useSearchParams()[0].get('partida');
  const { settings } = useSettings();
  const insights = useInsights();
  const [records, setRecords] = useState<Map<string, MistakeRecord> | null>(null);
  /** os que já passaram pela tela nesta visita */
  const [seen, setSeen] = useState<ReadonlySet<string>>(new Set());
  const [current, setCurrent] = useState<string | null>(null);
  const why = useRefutation(i18n);
  const [state, setState] = useState<'solving' | 'checking' | 'right' | 'good' | 'wrong'>('solving');
  const [note, setNote] = useState<'same' | 'worse' | null>(null);
  const [played, setPlayed] = useState<string | null>(null);
  const [syncKey, setSyncKey] = useState(0);
  const [promotion, setPromotion] = useState<{ from: string; to: string } | null>(null);
  const [verdict, setVerdict] = useState<MoveVerdict | null>(null);
  const clean = useRef(true);

  useEffect(() => {
    void listData<MistakeRecord>('train')
      .catch(() => [])
      .then((rows) => setRecords(new Map(rows.filter(([key]) => key.startsWith('mistake:')).map(([key, value]) => [key.slice(8), value]))));
  }, []);

  const queue = useMemo(() => {
    if (!records) return [];
    const list = gameId ? (insights?.mistakes ?? []).filter((mistake) => mistake.gameId === gameId).sort((a, b) => a.ply - b.ply) : pendingMistakes(insights, records);
    return list.filter((mistake) => !seen.has(mistake.id));
  }, [insights, records, seen, gameId]);
  // A posição na tela só muda quando a pessoa pede a próxima, mesmo que chegue análise nova no meio.
  const mistake = queue.find((item) => item.id === current) ?? queue[0];
  useEffect(() => {
    if (mistake && mistake.id !== current) setCurrent(mistake.id);
  }, [mistake, current]);
  useEffect(() => {
    setSeen(new Set());
    setCurrent(null);
  }, [gameId]);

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
    why.clear();
    setState('solving');
    setNote(null);
    setPlayed(null);
    setVerdict(null);
    return () => controller.abort();
  }, [mistake?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const chess = useMemo(() => {
    if (why.demo) return new Chess(why.demo.fen);
    const position = new Chess(mistake?.fen);
    if (played) position.move(played);
    return position;
  }, [mistake, played, why.demo]);
  const dests = useMemo(() => destsOf(chess), [chess]);

  if (!insights || !records) return <Loading />;

  if (!mistake) {
    const none = insights.mistakes.length === 0;
    if (gameId) {
      return (
        <div className="page page--narrow">
          <Link className="backlink" to={`/partidas/${gameId}`}>
            ‹ {t('mistakes.seeGame')}
          </Link>
          <header className="page__header">
            <h1 className="page__title">{t('mistakes.ofGame')}</h1>
          </header>
          <p className="lede">{t(seen.size > 0 ? 'mistakes.gameDone' : 'mistakes.gameNone')}</p>
          <div className="actions">
            {seen.size > 0 && (
              <button type="button" className="btn" onClick={() => setSeen(new Set())}>
                {t('openings.trainAgain')}
              </button>
            )}
            <Link className="btn btn--primary btn--large" to={seen.size > 0 ? '/treinar/erros' : `/partidas/${gameId}`}>
              {t(seen.size > 0 ? 'mistakes.all' : 'mistakes.seeGame')}
            </Link>
          </div>
        </div>
      );
    }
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
    void updateData<MistakeRecord | undefined>('train', `mistake:${mistake.id}`, undefined, (old) => nextMistake(old, solved));
    void logActivity('mistakes');
  };

  /** Lance que também não serve: volta a posição e mostra por quê. */
  const refuse = (kind: 'same' | 'worse', uci: string) => {
    clean.current = false;
    setPlayed(null);
    setVerdict(null);
    setNote(kind);
    setSyncKey((key) => key + 1);
    why.show(mistake.fen, uci);
  };

  const tryMove = async (from: string, to: string, promo?: string) => {
    const uci = from + to + (promo ?? '');
    const test = new Chess(mistake.fen);
    let san: string;
    try {
      san = test.move({ from, to, promotion: promo }).san;
    } catch {
      return setSyncKey((key) => key + 1);
    }
    setVerdict(null);
    if (settings.sound) playMove(san);
    if (uci === mistake.bestUci) {
      setPlayed(san);
      setVerdict({ at: to, ok: true });
      return finish('right');
    }
    if (san === mistake.played) return refuse('same', uci);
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
    setState('solving');
    refuse('worse', uci);
  };

  const giveUp = () => {
    why.stop();
    setVerdict(null);
    clean.current = false;
    setPlayed(null);
    setSyncKey((key) => key + 1);
    finish('wrong');
  };

  const shapes: BoardShape[] = over && !why.demo && state !== 'right' ? [{ at: mistake.bestUci.slice(0, 4), brush: 'green' }] : [];
  const moveNumber = `${Math.ceil(mistake.ply / 2)}${side === 'w' ? '.' : '...'}`;

  return (
    <div className="play lesson">
      <section className="play__stage">
        <div className="play__board">
          <Board
            key={mistake.id}
            intro={side}
            verdict={why.demo ? why.demo.verdict : verdict}
            lastMove={why.demo?.last}
            mate={chess.isCheckmate()}
            fen={chess.fen()}
            orientation={side}
            turn={chess.turn() as Side}
            movable={state === 'solving' && !why.demo ? side : undefined}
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
                <button type="button" className="btn btn--primary btn--large" onClick={() => setSeen((set) => new Set(set).add(mistake.id))}>
                  {t('mistakes.next')}
                </button>
                <Link className="btn" to={`/partidas/${mistake.gameId}`}>
                  {t('mistakes.seeGame')}
                </Link>
              </>
            ) : (
              <>
                <WhyButton why={why} />
                <button type="button" className="btn" onClick={giveUp} disabled={state === 'checking'}>
                  {t('learn.showAnswer')}
                </button>
              </>
            )
          }
        >
          {state === 'solving' &&
            (note ? (
              <>
                {note === 'same' && `${t('mistakes.same')} `}
                <WhyText why={why} />
              </>
            ) : (
              t('bar.best')
            ))}
          {state === 'wrong' && (why.text(true) || t('mistakes.back'))}
          {state === 'checking' && t('mistakes.checking')}
          {(state === 'right' || state === 'good') && t(`mistakes.${state}`, { move: showSan(mistake.bestSan) })}
        </MoveBar>
      </section>
      <Painel
        head={
            <header className="lesson__head">
              <Link className="backlink" to="/treinar">
                ‹ {t('nav.train')}
              </Link>
              <h1 className="lesson__title">{t(gameId ? 'mistakes.ofGame' : 'mistakes.title')}</h1>
              <p className="lesson__progress">{count('plan.mistakesLeft', queue.length)}</p>
            </header>
        }
      >
        <p className="lesson__text lesson__text--task">{t('mistakes.find', { move: `${moveNumber} ${showSan(mistake.played)}`, loss: Math.round(mistake.loss) })}</p>
        <p className="fineprint">{t('mistakes.rule')}</p>
      </Painel>
    </div>
  );
}
