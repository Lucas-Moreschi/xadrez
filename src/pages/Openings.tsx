import { useEffect, useMemo, useState } from 'react';
import { Chess } from 'chess.js';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Board, type BoardShape, type MoveVerdict } from '../components/Board';
import { MiniBoard } from '../components/MiniBoard';
import { Painel } from '../components/Painel';
import { MoveBar } from '../components/MoveBar';
import { PromotionPicker } from '../components/PromotionPicker';
import type { Side } from '../chess/clock';
import { destsOf, isPromotion, replay } from '../chess/game';
import { identifyOpening } from '../chess/openings';
import { useI18n, type Text } from '../i18n';
import { logActivity } from '../progress/day';
import { playMove } from '../sound';
import type { GameAnalysis } from '../analysis/review';
import { winFor } from '../analysis/score';
import { getData, listData, putData, updateData } from '../storage/data';
import { listGames } from '../storage/games';
import { useSettings } from '../storage/settings';
import { asGood, compareGames, nextLine, recordKey, type Habit, type LineRecord } from '../train/openings';
import { REPERTOIRES, type Repertoire, type RepertoireLine } from '../train/repertoires';
import { lossOf } from '../train/judge';
import { whyText, whyWrong } from '../train/why';
import '../styles/treinos.css';

const DAY = 24 * 60 * 60 * 1000;

interface CustomLine {
  name: string;
  side: Side;
  moves: string;
}

function customRepertoires(lines: readonly CustomLine[], name: (side: Side) => Text): Repertoire[] {
  return (['w', 'b'] as const)
    .map((side) => ({
      id: `meu-${side}`,
      side,
      levels: [0, 4] as [number, number],
      style: 'simple' as const,
      name: name(side),
      about: { pt: '', en: '' },
      lines: lines.filter((line) => line.side === side).map((line) => ({ name: { pt: line.name, en: line.name }, moves: line.moves, idea: { pt: '', en: '' } })),
    }))
    .filter((repertoire) => repertoire.lines.length > 0);
}

function useOpeningData() {
  const [records, setRecords] = useState<Map<string, LineRecord>>(new Map());
  const [custom, setCustom] = useState<CustomLine[]>([]);
  const [version, setVersion] = useState(0);
  useEffect(() => {
    void listData<LineRecord>('train').then((rows) => setRecords(new Map(rows.filter(([key]) => key.startsWith('rep:')))));
    void getData<{ lines: CustomLine[] }>('train', 'myrep').then((saved) => setCustom(saved?.lines ?? []));
  }, [version]);
  return { records, custom, reload: () => setVersion((n) => n + 1) };
}

/** Treina uma linha: o app joga pelo adversário e você precisa lembrar o seu lance. */
function Drill({ repertoire, line, onDone, onExit }: { repertoire: Repertoire; line: RepertoireLine; onDone: (clean: boolean) => void; onExit: () => void }) {
  const i18n = useI18n();
  const { t, tx, san: showSan, count } = i18n;
  const { settings } = useSettings();
  const moves = useMemo(() => line.moves.split(' '), [line]);
  const [ply, setPly] = useState(0);
  const [misses, setMisses] = useState(0);
  const [hint, setHint] = useState(false);
  /** o lance que a pessoa tentou no lugar do da linha: tão bom quanto ele, ou por que não */
  const [other, setOther] = useState<{ san: string; good: boolean; why: string } | null>(null);
  const [checking, setChecking] = useState(false);
  const [verdict, setVerdict] = useState<MoveVerdict | null>(null);
  const [syncKey, setSyncKey] = useState(0);
  const [promotion, setPromotion] = useState<{ from: string; to: string } | null>(null);
  const chess = useMemo(() => replay(moves.slice(0, ply)), [moves, ply]);
  const done = ply >= moves.length;
  const mine = !done && chess.turn() === repertoire.side;
  const expected = useMemo(() => {
    if (done) return null;
    const test = new Chess(chess.fen());
    return test.move(moves[ply]);
  }, [chess, done, moves, ply]);

  // O adversário responde sozinho.
  useEffect(() => {
    if (done || mine) return;
    const timer = window.setTimeout(() => {
      if (settings.sound) playMove(moves[ply]);
      setVerdict(null);
      setPly((n) => n + 1);
    }, 450);
    return () => window.clearTimeout(timer);
  }, [done, mine, ply]); // eslint-disable-line react-hooks/exhaustive-deps

  const tryMove = async (from: string, to: string, promo?: string) => {
    if (!expected || checking) return;
    if (expected.from === from && expected.to === to && (expected.promotion ?? undefined) === promo) {
      if (settings.sound) playMove(expected.san);
      setHint(false);
      setOther(null);
      setVerdict({ at: to, ok: true });
      setPly((n) => n + 1);
      return;
    }
    const fen = chess.fen();
    let san: string;
    try {
      san = new Chess(fen).move({ from, to, promotion: promo }).san;
    } catch {
      return setSyncKey((key) => key + 1);
    }
    // Não é o da linha, mas pode ser tão bom quanto ele: quem diz é o motor.
    setChecking(true);
    const [mine, theirs] = [await whyWrong(fen, from + to + (promo ?? '')).catch(() => null), await lossOf(fen, expected.san).catch(() => null)];
    setChecking(false);
    const good = asGood(mine?.loss ?? null, theirs);
    if (!good) setMisses((n) => n + 1);
    setOther({ san, good, why: mine && mine.loss >= 5 ? whyText(mine, i18n, true) : '' });
    setVerdict(good ? null : { at: to, ok: false });
    setHint(true);
    setSyncKey((key) => key + 1);
  };

  const shapes: BoardShape[] = hint && expected ? [{ at: expected.from + expected.to, brush: 'green' }] : [];
  const last = ply > 0 ? (() => { const before = replay(moves.slice(0, ply - 1)); const move = before.move(moves[ply - 1]); return [move.from, move.to] as [string, string]; })() : undefined;
  const opening = useMemo(() => {
    const walk = new Chess();
    const fens = moves.slice(0, ply).map((san) => { walk.move(san); return walk.fen(); });
    return identifyOpening(fens)?.opening;
  }, [moves, ply]);

  return (
    <div className="play lesson">
      <section className="play__stage">
        <div className="play__board">
          <Board
            fen={chess.fen()}
            orientation={repertoire.side}
            turn={chess.turn() as Side}
            movable={mine && !checking ? repertoire.side : undefined}
            dests={destsOf(chess)}
            lastMove={last}
            coordinates={settings.coordinates}
            syncKey={syncKey}
            shapes={shapes}
            verdict={verdict}
            intro={repertoire.side}
            onMove={(from, to) => (isPromotion(chess, from, to) ? setPromotion({ from, to }) : void tryMove(from, to))}
          />
          {promotion && (
            <PromotionPicker
              side={repertoire.side}
              onCancel={() => { setPromotion(null); setSyncKey((key) => key + 1); }}
              onPick={(piece) => { const { from, to } = promotion; setPromotion(null); void tryMove(from, to, piece); }}
            />
          )}
        </div>
        <MoveBar
          side={repertoire.side}
          kind={done ? (misses === 0 ? 'right' : 'info') : hint ? (other?.good ? 'info' : 'wrong') : undefined}
          title={done ? (misses === 0 ? t('openings.clean') : count('openings.missed', misses)) : hint ? (other?.good ? t('openings.alsoGood', { move: showSan(other.san) }) : t('openings.notLine')) : undefined}
          actions={
            done && (
              <button type="button" className="btn btn--primary btn--large" onClick={() => onDone(misses === 0)}>
                {t('learn.continue')}
              </button>
            )
          }
        >
          {checking
            ? t('mistakes.checking')
            : done
              ? tx(line.idea)
              : hint && expected ? `${other?.why ? `${other.why} ` : ''}${t('openings.wrong', { move: showSan(expected.san) })}` : t('openings.yourMove')}
        </MoveBar>
      </section>
      <Painel
        head={
            <header className="lesson__head">
              <button type="button" className="backlink" onClick={onExit}>
                ‹ {tx(repertoire.name)}
              </button>
              <h1 className="lesson__title">{tx(line.name)}</h1>
              <p className="lesson__progress">
                {Math.min(ply, moves.length)} / {moves.length}
              </p>
            </header>
        }
      >
        {opening && <p className="lesson__turn">{tx(opening.name)}</p>}
        <p className="lesson__text openings__moves">{showSan(moves.slice(0, ply).map((san, i) => (i % 2 === 0 ? `${i / 2 + 1}. ${san}` : san)).join(' '))}</p>
      </Painel>
    </div>
  );
}

/** Monta uma linha própria jogando os lances dos dois lados. */
function Builder({ onSave, onExit }: { onSave: (line: CustomLine) => void; onExit: () => void }) {
  const { t, san: showSan } = useI18n();
  const { settings } = useSettings();
  const [moves, setMoves] = useState<string[]>([]);
  const [side, setSide] = useState<Side>('w');
  const [name, setName] = useState('');
  const [promotion, setPromotion] = useState<{ from: string; to: string } | null>(null);
  const [syncKey, setSyncKey] = useState(0);
  const chess = useMemo(() => replay(moves), [moves]);
  const opening = useMemo(() => {
    const walk = new Chess();
    return identifyOpening(moves.map((san) => { walk.move(san); return walk.fen(); }))?.opening;
  }, [moves]);
  const add = (from: string, to: string, promo?: string) => {
    try {
      const made = new Chess(chess.fen()).move({ from, to, promotion: promo });
      if (settings.sound) playMove(made.san);
      setMoves((list) => [...list, made.san]);
    } catch {
      setSyncKey((key) => key + 1);
    }
  };
  // A linha tem de terminar num lance de quem estuda.
  const endsOnMine = moves.length > 0 && (moves.length % 2 === 1) === (side === 'w');
  return (
    <div className="play lesson">
      <section className="play__stage">
        <div className="play__board">
          <Board fen={chess.fen()} orientation={side} turn={chess.turn() as Side} movable="both" dests={destsOf(chess)} coordinates={settings.coordinates} syncKey={syncKey} onMove={(from, to) => (isPromotion(chess, from, to) ? setPromotion({ from, to }) : add(from, to))} />
          {promotion && (
            <PromotionPicker side={chess.turn() as Side} onCancel={() => { setPromotion(null); setSyncKey((key) => key + 1); }} onPick={(piece) => { const { from, to } = promotion; setPromotion(null); add(from, to, piece); }} />
          )}
        </div>
      </section>
      <aside className="panel lesson__panel panel--embaixo">
        <header className="lesson__head">
          <button type="button" className="backlink" onClick={onExit}>
            ‹ {t('openings.title')}
          </button>
          <h1 className="lesson__title">{t('openings.newLine')}</h1>
        </header>
        <p className="lesson__text">{t('openings.builderHelp')}</p>
        <fieldset className="field">
          <legend>{t('openings.studyAs')}</legend>
          <div className="segmented">
            {(['w', 'b'] as const).map((value) => (
              <label key={value} className="segmented__option">
                <input type="radio" name="rep-side" checked={side === value} onChange={() => setSide(value)} />
                <span>{t(`side.${value}`)}</span>
              </label>
            ))}
          </div>
        </fieldset>
        <p className="lesson__text openings__moves">{showSan(moves.map((san, i) => (i % 2 === 0 ? `${i / 2 + 1}. ${san}` : san)).join(' ')) || '…'}</p>
        {opening && <p className="lesson__turn">{opening.name.pt === opening.name.en ? opening.name.pt : t('openings.recognized', { name: opening.name[settings.lang] })}</p>}
        <label className="field" htmlFor="line-name">
          <span>{t('openings.lineName')}</span>
          <input id="line-name" className="input" value={name} placeholder={opening?.name[settings.lang] ?? ''} onChange={(event) => setName(event.target.value)} />
        </label>
        {moves.length >= 4 && !endsOnMine && <p className="field__note">{t('openings.endOnYours')}</p>}
        <div className="actions">
          <button type="button" className="btn btn--primary" disabled={moves.length < 4 || !endsOnMine} onClick={() => onSave({ name: name.trim() || opening?.name[settings.lang] || t('openings.unnamed'), side, moves: moves.join(' ') })}>
            {t('openings.save')}
          </button>
          <button type="button" className="btn" disabled={moves.length === 0} onClick={() => setMoves((list) => list.slice(0, -1))}>
            {t('play.undo')}
          </button>
        </div>
      </aside>
    </div>
  );
}

/** Quantos desvios mostrar: os que mais se repetem. */
const HABITS = 4;

/** Em que lance a pessoa saiu deste repertório nas partidas dela. */
function OwnGames({ repertoire, onTrain }: { repertoire: Repertoire; onTrain: (line: number) => void }) {
  const { t, count, san } = useI18n();
  const [found, setFound] = useState<{ games: number; kept: number; habits: Array<Habit & { fine: boolean }> } | null>(null);
  useEffect(() => {
    let alive = true;
    void (async () => {
      const result = compareGames(repertoire, await listGames());
      const habits = await Promise.all(
        result.habits.slice(0, HABITS).map(async (habit) => {
          // Se a partida foi analisada, dá para dizer se o lance era bom mesmo fora da linha.
          const positions = (await getData<GameAnalysis>('analysis', habit.gameId))?.positions;
          const [before, after] = [positions?.[habit.ply], positions?.[habit.ply + 1]];
          return { ...habit, fine: Boolean(before && after && winFor(before.cp, repertoire.side) - winFor(after.cp, repertoire.side) < 2) };
        }),
      );
      if (alive) setFound({ ...result, habits });
    })().catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [repertoire]);

  if (!found || found.games === 0) return null;
  return (
    <section className="themes">
      <h2 className="themes__title">{t('openings.own')}</h2>
      <p className="field__note">
        {count('openings.ownGames', found.games)} {found.kept > 0 && count('openings.ownKept', found.kept)}
      </p>
      <ul className="session">
        {found.habits.map((habit) => (
          <li key={`${habit.fen}${habit.played}`} className="session__row openings__habit">
            <MiniBoard fen={habit.fen} orientation={repertoire.side} />
            <span className="session__text">
              <strong>{t('openings.left', { n: Math.floor(habit.ply / 2) + 1 })}</strong>
              <span>
                {t('openings.leftHow', { played: san(habit.played), expected: habit.expected.map(san).join(t('openings.or')) })} {habit.times > 1 && t('openings.leftTimes', { n: habit.times })} {habit.fine && t('openings.leftFine')}
              </span>
            </span>
            <button type="button" className="btn" onClick={() => onTrain(habit.line)}>
              {t('openings.trainLine')}
            </button>
            <Link className="btn btn--quiet" to={`/partidas/${habit.gameId}`}>
              {t('mistakes.seeGame')}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** A posição que identifica o repertório: três lances de cada lado da linha principal. */
const startOf = (repertoire: Repertoire) => replay((repertoire.lines[0]?.moves ?? '').split(' ').filter(Boolean).slice(0, 6)).fen();

/** Aberturas: repertórios prontos por nível e estilo, o seu próprio, e o treino das linhas com repetição espaçada. */
export default function OpeningsPage() {
  const { t, tx, count } = useI18n();
  const { id } = useParams();
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const { records, custom, reload } = useOpeningData();
  const [session, setSession] = useState(0);
  /** a linha própria esperando a confirmação para ser apagada */
  const [removing, setRemoving] = useState<string | null>(null);

  const all = useMemo(
    () => [...customRepertoires(custom, (side) => ({ pt: `Meu repertório de ${side === 'w' ? 'brancas' : 'pretas'}`, en: `My ${side === 'w' ? 'White' : 'Black'} repertoire` })), ...REPERTOIRES],
    [custom],
  );
  const now = Date.now();
  const isDue = (repertoire: Repertoire, line: RepertoireLine) => (records.get(recordKey(repertoire.id, line))?.due ?? 0) <= now;
  const dueOf = (repertoire: Repertoire) => repertoire.lines.filter((line) => isDue(repertoire, line));

  if (id === 'nova') {
    return (
      <Builder
        onExit={() => navigate('/treinar/aberturas')}
        onSave={(line) => {
          void putData('train', 'myrep', { lines: [...custom, line] }).then(() => {
            reload();
            navigate(`/treinar/aberturas/meu-${line.side}`);
          });
        }}
      />
    );
  }

  const repertoire = all.find((item) => item.id === id);
  if (repertoire) {
    const index = params.get('linha');
    const line = index === null ? undefined : index === 'proxima' ? (dueOf(repertoire)[0] ?? repertoire.lines[session % repertoire.lines.length]) : repertoire.lines[Number(index)];
    if (line) {
      return (
        <Drill
          key={`${line.moves}:${session}`}
          repertoire={repertoire}
          line={line}
          onExit={() => setParams({})}
          onDone={(clean) => {
            void updateData<LineRecord | undefined>('train', recordKey(repertoire.id, line), undefined, (old) => nextLine(old, clean)).then(reload);
            void logActivity('openings');
            setSession((n) => n + 1);
            if (index !== 'proxima' || (clean && dueOf(repertoire).filter((item) => item !== line).length === 0)) setParams({});
          }}
        />
      );
    }
    const due = dueOf(repertoire).length;
    return (
      <div className="page page--narrow">
        <Link className="backlink" to="/treinar/aberturas">
          ‹ {t('openings.title')}
        </Link>
        <header className="page__header">
          <h1 className="page__title">{tx(repertoire.name)}</h1>
        </header>
        {tx(repertoire.about) && <p className="lede">{tx(repertoire.about)}</p>}
        <div className="actions">
          <button type="button" className="btn btn--primary btn--large" onClick={() => setParams({ linha: 'proxima' })}>
            {due > 0 ? count('openings.trainDue', due) : t('openings.trainAgain')}
          </button>
          <Link className="btn btn--large" to="/jogar" state={{ opening: repertoire.id }}>
            {t('openings.playBot')}
          </Link>
        </div>
        <ul className="session openings__lines">
          {repertoire.lines.map((item, i) => {
            const record = records.get(recordKey(repertoire.id, item));
            return (
              <li key={item.moves} className={`session__row${record && record.due > now ? ' session__row--done' : ''}`}>
                <span className="session__check" aria-hidden="true">
                  {record && record.due > now ? '✓' : ''}
                </span>
                <span className="session__text">
                  <strong>{tx(item.name)}</strong>
                  <span>{!record ? t('openings.new') : record.due > now ? t('openings.nextIn', { n: Math.max(1, Math.round((record.due - now) / DAY)) }) : t('openings.due')}</span>
                </span>
                <button type="button" className="btn" onClick={() => setParams({ linha: String(i) })}>
                  {t('openings.train')}
                </button>
                {repertoire.id.startsWith('meu-') &&
                  (removing === item.moves ? (
                    <span className="actions actions--confirm">
                      <span>{t('openings.removeSure')}</span>
                      <button
                        type="button"
                        className="btn btn--quiet-danger"
                        onClick={() => void putData('train', 'myrep', { lines: custom.filter((saved) => !(saved.moves === item.moves && saved.side === repertoire.side)) }).then(reload)}
                      >
                        {t('openings.removeYes')}
                      </button>
                      <button type="button" className="btn" autoFocus onClick={() => setRemoving(null)}>
                        {t('openings.removeNo')}
                      </button>
                    </span>
                  ) : (
                    <button type="button" className="btn btn--quiet-danger" onClick={() => setRemoving(item.moves)}>
                      {t('openings.remove')}
                    </button>
                  ))}
              </li>
            );
          })}
        </ul>
        <OwnGames repertoire={repertoire} onTrain={(line) => setParams({ linha: String(line) })} />
      </div>
    );
  }

  return (
    <div className="page">
      <Link className="backlink" to="/treinar">
        ‹ {t('nav.train')}
      </Link>
      <header className="page__header">
        <h1 className="page__title">{t('openings.title')}</h1>
        <div className="actions">
          <Link className="btn" to="/analise" state={{ explore: true }}>
            {t('explore.title')}
          </Link>
          <Link className="btn" to="/treinar/aberturas/nova">
            {t('openings.newLine')}
          </Link>
        </div>
      </header>
      <p className="lede">{t('openings.help')}</p>
      {(['w', 'b'] as const).map((side) => (
        <section key={side} className="themes">
          <h2 className="themes__title">{t(side === 'w' ? 'openings.asWhite' : 'openings.asBlack')}</h2>
          <ul className="cartas">
            {all
              .filter((item) => item.side === side)
              .map((item) => {
                const started = item.lines.filter((line) => records.has(recordKey(item.id, line))).length;
                const due = started > 0 ? dueOf(item).length : 0;
                return (
                  <li key={item.id}>
                    <Link className="carta" to={`/treinar/aberturas/${item.id}`}>
                      <MiniBoard fen={startOf(item)} orientation={item.side} />
                      <span className="carta__texto">
                      <strong>
                        {tx(item.name)} {due > 0 && <span className="tag tag--inaccuracy">{count('openings.dueCount', due)}</span>}
                      </strong>
                      <span>
                        {item.id.startsWith('meu-')
                          ? count('openings.lines', item.lines.length)
                          : `${t(`openings.style.${item.style}`)}, ${t('openings.levels', { from: item.levels[0], to: item.levels[1] })}, ${count('openings.lines', item.lines.length)}`}
                      </span>
                      </span>
                    </Link>
                  </li>
                );
              })}
          </ul>
        </section>
      ))}
    </div>
  );
}
