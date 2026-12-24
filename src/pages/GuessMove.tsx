import { useEffect, useMemo, useRef, useState } from 'react';
import { Chess } from 'chess.js';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Board, type MoveVerdict } from '../components/Board';
import { MiniBoard } from '../components/MiniBoard';
import { MoveBar } from '../components/MoveBar';
import { PromotionPicker } from '../components/PromotionPicker';
import type { Side } from '../chess/clock';
import { destsOf, isPromotion, replay } from '../chess/game';
import { useI18n } from '../i18n';
import { logActivity } from '../progress/day';
import { playMove } from '../sound';
import { getData, listData, putData } from '../storage/data';
import { useSettings } from '../storage/settings';
import { CLASSICS, type Classic } from '../train/classics';
import { lossOf } from '../train/judge';

type Verdict = 'same' | 'good' | 'miss';
const POINTS: Record<Verdict, number> = { same: 3, good: 2, miss: 0 };

function Game({ game, onExit }: { game: Classic; onExit: () => void }) {
  const { t, tx, san: showSan } = useI18n();
  const { settings } = useSettings();
  const moves = useMemo(() => game.moves.split(' '), [game]);
  const first = (game.from - 1) * 2 + (game.hero === 'w' ? 0 : 1);
  const [ply, setPly] = useState(first);
  const [verdicts, setVerdicts] = useState<Verdict[]>([]);
  const [last, setLast] = useState<{ verdict: Verdict; played: string; actual: string } | null>(null);
  const [mark, setMark] = useState<MoveVerdict | null>(null);
  const [checking, setChecking] = useState(false);
  const [syncKey, setSyncKey] = useState(0);
  const [promotion, setPromotion] = useState<{ from: string; to: string } | null>(null);
  const saved = useRef(false);
  const chess = useMemo(() => replay(moves.slice(0, ply)), [moves, ply]);
  const done = ply >= moves.length;
  const mine = !done && chess.turn() === game.hero;
  const total = Math.ceil((moves.length - first) / 2);
  const score = verdicts.reduce((sum, verdict) => sum + POINTS[verdict], 0);

  // A resposta do adversário entra sozinha, depois de um instante para ler o veredito.
  useEffect(() => {
    if (done || mine) return;
    const timer = window.setTimeout(() => {
      if (settings.sound) playMove(moves[ply]);
      setMark(null);
      setPly((n) => n + 1);
    }, 700);
    return () => window.clearTimeout(timer);
  }, [done, mine, ply]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!done || saved.current) return;
    saved.current = true;
    const percent = Math.round((score / (total * 3)) * 100);
    void getData<number>('train', `guess:${game.id}`).then((old) => { if (percent > (old ?? -1)) void putData('train', `guess:${game.id}`, percent); });
    void logActivity('drills');
  }, [done]); // eslint-disable-line react-hooks/exhaustive-deps

  const guess = async (from: string, to: string, promo?: string) => {
    const fen = chess.fen();
    let played: string;
    try {
      played = new Chess(fen).move({ from, to, promotion: promo }).san;
    } catch {
      return setSyncKey((key) => key + 1);
    }
    const actual = moves[ply];
    let verdict: Verdict = 'same';
    if (played !== actual) {
      setChecking(true);
      const loss = await lossOf(fen, played).catch(() => null);
      setChecking(false);
      verdict = loss !== null && loss <= 3 ? 'good' : 'miss';
    }
    setVerdicts((list) => [...list, verdict]);
    setLast({ verdict, played, actual });
    setMark({ at: to, ok: verdict !== 'miss' });
    if (settings.sound) playMove(actual);
    setPly((n) => n + 1);
    setSyncKey((key) => key + 1);
  };

  const lastMove = useMemo(() => {
    if (ply === 0) return undefined;
    const before = replay(moves.slice(0, ply - 1));
    const move = before.move(moves[ply - 1]);
    return [move.from, move.to] as [string, string];
  }, [moves, ply]);

  return (
    <div className="play lesson">
      <section className="play__stage">
        <div className="play__board">
          <Board
            fen={chess.fen()}
            orientation={game.hero}
            turn={chess.turn() as Side}
            movable={mine && !checking ? game.hero : undefined}
            dests={destsOf(chess)}
            lastMove={lastMove}
            check={chess.inCheck()}
            coordinates={settings.coordinates}
            syncKey={syncKey}
            verdict={mark}
            intro={game.hero}
            onMove={(from, to) => (isPromotion(chess, from, to) ? setPromotion({ from, to }) : void guess(from, to))}
          />
          {promotion && (
            <PromotionPicker
              side={game.hero}
              onCancel={() => { setPromotion(null); setSyncKey((key) => key + 1); }}
              onPick={(piece) => { const { from, to } = promotion; setPromotion(null); void guess(from, to, piece); }}
            />
          )}
        </div>
        <MoveBar
          side={game.hero}
          kind={last && !checking ? (last.verdict === 'miss' ? 'wrong' : last.verdict === 'good' ? 'info' : 'right') : undefined}
          title={last && !checking ? t(`guess.${last.verdict}`, { played: showSan(last.played), actual: showSan(last.actual) }) : undefined}
          actions={
            done && (
              <button type="button" className="btn btn--primary btn--large" onClick={onExit}>
                {t('learn.continue')}
              </button>
            )
          }
        >
          {checking ? t('mistakes.checking') : mine ? t('guess.yourMove', { n: verdicts.length + 1, total }) : !done && t('bar.wait')}
        </MoveBar>
      </section>
      <aside className="panel lesson__panel">
        <header className="lesson__head">
          <button type="button" className="backlink" onClick={onExit}>
            ‹ {t('guess.title')}
          </button>
          <p className="lesson__title">
            {game.white} x {game.black}
          </p>
          <p className="lesson__progress">
            {t('guess.score', { score, max: verdicts.length * 3 })}
          </p>
        </header>
        <p className="lesson__turn">
          {game.place}, {game.year}. {t('guess.youAre', { name: game.hero === 'w' ? game.white : game.black })}
        </p>
        <p className="lesson__text">{tx(game.about)}</p>
        {done && (
          <p className="scorecard">
            <span className="scorecard__number">{Math.round((score / (total * 3)) * 100)}%</span>
            {t('guess.final', { same: verdicts.filter((verdict) => verdict === 'same').length, total })}
          </p>
        )}
      </aside>
    </div>
  );
}

const middles = new Map<string, string>();
/** Uma posição do meio da partida: dá para reconhecer sem entregar o final. */
function middleOf(game: Classic): string {
  const moves = game.moves.split(' ');
  if (!middles.has(game.id)) middles.set(game.id, replay(moves.slice(0, Math.floor(moves.length * 0.6))).fen());
  return middles.get(game.id)!;
}

/** Adivinhe o lance: jogue partidas clássicas no lugar do vencedor, um lance por vez. */
export default function GuessMovePage() {
  const { t, tx } = useI18n();
  const { id } = useParams();
  const navigate = useNavigate();
  const [best, setBest] = useState<Map<string, number>>(new Map());
  useEffect(() => {
    void listData<number>('train').then((rows) => setBest(new Map(rows.filter(([key]) => key.startsWith('guess:')).map(([key, value]) => [key.slice(6), value]))));
  }, [id]);

  const game = CLASSICS.find((item) => item.id === id);
  if (game) return <Game key={game.id} game={game} onExit={() => navigate('/treinar/adivinhe')} />;

  return (
    <div className="page">
      <Link className="backlink" to="/treinar">
        ‹ {t('nav.train')}
      </Link>
      <header className="page__header">
        <h1 className="page__title">{t('guess.title')}</h1>
      </header>
      <p className="lede">{t('guess.help')}</p>
      <ul className="cartas cartas--largas">
        {CLASSICS.map((item) => (
          <li key={item.id}>
            <Link className="carta" to={`/treinar/adivinhe/${item.id}`}>
              <MiniBoard fen={middleOf(item)} orientation={item.hero} />
              <span className="carta__texto">
              <strong>
                {item.white} x {item.black}, {item.year} {best.has(item.id) && <span className="tag tag--best">{best.get(item.id)}%</span>}
              </strong>
              <span>{tx(item.about)}</span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
