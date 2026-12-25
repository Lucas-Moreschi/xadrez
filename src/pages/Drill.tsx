import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Chess, type Square } from 'chess.js';
import { Link } from 'react-router-dom';
import type { Side } from '../chess/clock';
import { destsOf, uciToMove } from '../chess/game';
import { Board, type BoardShape } from '../components/Board';
import { LoadError } from '../components/LoadError';
import { Loading } from '../components/Loading';
import { Painel } from '../components/Painel';
import { MoveBar } from '../components/MoveBar';
import { useI18n, type MessageKey } from '../i18n';
import { logActivity } from '../progress/day';
import { playSound } from '../sound';
import { getData, updateData } from '../storage/data';
import { loadProfile } from '../storage/profile';
import { useSettings } from '../storage/settings';
import { capturesOf, isSafe, loadDrills, passTurn, pickRound, type LooseDrill, type SafeDrill, type ThreatDrill } from '../train/drills';
import { useRefutation } from '../train/why';

export type DrillKind = 'solto' | 'capturar' | 'ameaca';
const FILE = { solto: 'loose', capturar: 'safe', ameaca: 'threat' } as const;
const KINDS: DrillKind[] = ['solto', 'capturar', 'ameaca'];
const ROUND = 10;

interface DrillRecord {
  best: number;
  runs: number;
  /** as últimas posições vistas, para não repetir */
  seen: string[];
}
const EMPTY: DrillRecord = { best: 0, runs: 0, seen: [] };

const sanOf = (fen: string, uci: string) => new Chess(fen).move(uciToMove(uci)).san;
const afterOf = (fen: string, uci: string) => new Chess(fen).move(uciToMove(uci)).after;
const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

interface StageProps<T> {
  drill: T;
  /** só a primeira resposta conta */
  onAnswer: (right: boolean) => void;
  /** botão de seguir, quando o exercício acabou */
  next: ReactNode;
}

/** Os treinos de atenção: uma rodada de dez posições, com a explicação logo depois de cada resposta. */
export default function DrillPage({ kind }: { kind: DrillKind }) {
  const { t, count } = useI18n();
  const { settings } = useSettings();
  const [list, setList] = useState<Array<LooseDrill | SafeDrill | ThreatDrill> | null>(null);
  const [failed, setFailed] = useState(false);
  const [round, setRound] = useState(0);
  const [index, setIndex] = useState(0);
  const [results, setResults] = useState<boolean[]>([]);
  const [best, setBest] = useState(0);
  const key = `drill:${kind}`;

  useEffect(() => {
    let alive = true;
    setList(null);
    setFailed(false);
    setIndex(0);
    setResults([]);
    void (async () => {
      const [all, record, profile] = await Promise.all([loadDrills(), getData<DrillRecord>('train', key), loadProfile()]);
      if (!alive) return;
      setBest(record?.best ?? 0);
      const pool: Array<LooseDrill | SafeDrill | ThreatDrill> = all[FILE[kind]];
      setList(pickRound(pool, profile.puzzle.r, ROUND, new Set(record?.seen)));
    })().catch(() => alive && setFailed(true));
    return () => {
      alive = false;
    };
  }, [kind, key, round]);

  const drill = list?.[index];
  const right = results.filter(Boolean).length;

  const answer = (ok: boolean) => {
    if (!drill || results.length > index) return;
    if (settings.sound) playSound(ok ? 'right' : 'wrong');
    setResults([...results, ok]);
    const last = index + 1 === list!.length;
    const score = right + (ok ? 1 : 0);
    if (last) void logActivity('drills');
    void updateData<DrillRecord>('train', key, EMPTY, (old) => ({
      best: last ? Math.max(old.best, score) : old.best,
      runs: old.runs + (last ? 1 : 0),
      seen: [...old.seen, drill.fen].slice(-120),
    })).then((saved) => setBest(saved.best));
  };

  if (failed || (list && !drill)) {
    return (
      <div className="page page--narrow">
        <Link className="backlink" to="/treinar">
          ‹ {t('nav.train')}
        </Link>
        <header className="page__header">
          <h1 className="page__title">{t(`drill.${kind}.title`)}</h1>
        </header>
        {failed ? (
          <LoadError onRetry={() => setRound((n) => n + 1)} />
        ) : (
          <>
            <p className="scorecard">
              <span className="scorecard__number">{right}</span>
              {count('drill.score', right, { total: list!.length })}
            </p>
            <p className="field__note">{t('drill.best', { n: best, total: ROUND })}</p>
            <div className="actions">
              <button type="button" className="btn btn--primary btn--large" onClick={() => setRound((n) => n + 1)}>
                {t('vision.again')}
              </button>
              {KINDS.filter((other) => other !== kind).map((other) => (
                <Link key={other} className="btn" to={`/treinar/${other}`}>
                  {t(`drill.${other}.title`)}
                </Link>
              ))}
            </div>
          </>
        )}
      </div>
    );
  }
  if (!list || !drill) return <Loading />;

  const props = {
    onAnswer: answer,
    next: (
      <button type="button" className="btn btn--primary btn--large" onClick={() => setIndex((n) => n + 1)}>
        {t('learn.continue')}
      </button>
    ),
  };
  return (
    <div className="play lesson">
      <section className="play__stage" data-drill={drill.fen}>
        {kind === 'solto' && <Loose key={drill.fen} drill={drill as LooseDrill} {...props} />}
        {kind === 'capturar' && <Safe key={drill.fen} drill={drill as SafeDrill} {...props} />}
        {kind === 'ameaca' && <Threat key={drill.fen} drill={drill as ThreatDrill} {...props} />}
      </section>
      <Painel
        head={
            <header className="lesson__head">
              <Link className="backlink" to="/treinar">
                ‹ {t('nav.train')}
              </Link>
              <h1 className="lesson__title">{t(`drill.${kind}.title`)}</h1>
              <p className="lesson__progress">{t('drill.at', { n: index + 1, total: list.length })}</p>
            </header>
        }
      >
        <p className="lesson__text">{t(`drill.${kind}.how`)}</p>
        {best > 0 && <p className="field__note">{t('drill.best', { n: best, total: ROUND })}</p>}
      </Painel>
    </div>
  );
}

function Loose({ drill, onAnswer, next }: StageProps<LooseDrill>) {
  const { t, san } = useI18n();
  const { settings } = useSettings();
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [checked, setChecked] = useState(false);
  const chess = useMemo(() => new Chess(drill.fen), [drill]);
  const side = chess.turn() as Side;
  const right = picked.size === drill.answer.length && drill.answer.every((square) => picked.has(square));

  const marks = useMemo(() => {
    const map = new Map<string, string>();
    for (const square of picked) map.set(square, !checked ? 'pick' : drill.answer.includes(square) ? 'pick-ok' : 'pick-bad');
    if (checked) for (const square of drill.answer) if (!picked.has(square)) map.set(square, 'pick-missing');
    return map;
  }, [picked, checked, drill]);

  const select = (square: string) => {
    const piece = chess.get(square as Square);
    if (checked || !piece || piece.color === side) return;
    setPicked((old) => {
      const set = new Set(old);
      if (!set.delete(square)) set.add(square);
      return set;
    });
  };

  /** Uma frase por casa: as marcadas por engano primeiro, depois as soltas. */
  const lines = useMemo(() => {
    if (!checked) return [];
    const captures = capturesOf(drill.fen);
    return [...[...picked].filter((square) => !drill.answer.includes(square)), ...drill.answer].map((square) => {
      const piece = capital(t(`explain.the.${chess.get(square as Square)!.type}` as MessageKey));
      const capture = captures.find((item) => item.to === square);
      if (!capture) return t('drill.solto.reach', { square });
      const move = san(sanOf(drill.fen, capture.move));
      if (drill.answer.includes(square)) return t('drill.solto.free', { piece, square, san: move });
      const reply = new Chess(afterOf(drill.fen, capture.move)).moves({ verbose: true }).find((item) => item.to === square);
      return t('drill.solto.defended', { piece, square, san: move, reply: reply ? san(reply.san) : '' });
    });
  }, [checked, drill, picked, chess, t, san]);

  return (
    <>
      <div className="play__board">
        <Board fen={drill.fen} orientation={side} turn={side} coordinates={settings.coordinates} marks={marks} onSelect={select} />
      </div>
      <MoveBar
        side={side}
        kind={checked ? (right ? 'right' : 'wrong') : undefined}
        title={checked ? t(right ? 'drill.solto.right' : 'drill.solto.wrong') : undefined}
        actions={
          checked ? (
            next
          ) : (
            <button
              type="button"
              className="btn btn--primary btn--large"
              disabled={picked.size === 0}
              onClick={() => {
                setChecked(true);
                onAnswer(right);
              }}
            >
              {t('drill.solto.check')}
            </button>
          )
        }
      >
        {checked ? lines.join(' ') : picked.size === 0 ? t('drill.solto.ask') : t('bar.picked', { n: picked.size })}
      </MoveBar>
    </>
  );
}

function Safe({ drill, onAnswer, next }: StageProps<SafeDrill>) {
  const i18n = useI18n();
  const { t, san } = i18n;
  const { settings } = useSettings();
  const show = useRefutation(i18n);
  const [said, setSaid] = useState<boolean | null>(null);
  const safe = isSafe(drill);

  const facts = useMemo(() => {
    const move = new Chess(drill.fen).move(uciToMove(drill.move));
    const chess = new Chess(move.after);
    const replies = drill.line.map((uci) => chess.move(uciToMove(uci)).san);
    // Na boa troca, o que se mostra é o adversário tomando de volta, e não a melhor resposta dele.
    const back = drill.reason === 'gain' ? new Chess(move.after).moves({ verbose: true }).find((reply) => reply.to === move.to) : undefined;
    const line = drill.reason === 'free' ? [] : back ? [back.from + back.to + (back.promotion ?? '')] : drill.line;
    return { move, replies, frames: [drill.move, ...line] };
  }, [drill]);
  const { move, replies, frames } = facts;
  const side = move.color as Side;
  const text = () => {
    const vars = {
      piece: t(`explain.the.${move.captured}` as MessageKey),
      by: t(`explain.the.${move.piece}` as MessageKey),
      reply: replies[0] ? san(replies[0]) : '',
      last: replies.length > 0 ? san(replies[replies.length - 1]) : '',
    };
    return t(drill.reason === 'mate' && replies.length > 1 ? 'drill.capturar.mate2' : `drill.capturar.${drill.reason}`, vars);
  };

  const say = (yes: boolean) => {
    if (said !== null) return;
    setSaid(yes);
    onAnswer(yes === safe);
    show.play(drill.fen, frames, safe);
  };

  const fen = show.demo?.fen ?? drill.fen;
  const shapes: BoardShape[] = show.demo ? [] : [{ at: drill.move.slice(0, 4), brush: said === null ? 'blue' : safe ? 'green' : 'red' }];
  return (
    <>
      <div className="play__board">
        <Board
          fen={fen}
          orientation={side}
          turn={fen.split(' ')[1] as Side}
          lastMove={show.demo?.last}
          verdict={show.demo?.verdict}
          mate={new Chess(fen).isCheckmate()}
          shapes={shapes}
          coordinates={settings.coordinates}
        />
      </div>
      <MoveBar
        side={side}
        kind={said === null ? undefined : said === safe ? 'right' : 'wrong'}
        title={said === null ? undefined : t(safe ? 'drill.capturar.isYes' : 'drill.capturar.isNo')}
        actions={
          said === null ? (
            <>
              <button type="button" className="btn btn--large" onClick={() => say(true)}>
                {t('drill.capturar.yes')}
              </button>
              <button type="button" className="btn btn--large" onClick={() => say(false)}>
                {t('drill.capturar.no')}
              </button>
            </>
          ) : (
            <>
              {next}
              {!show.demo && (
                <button type="button" className="btn" onClick={() => show.play(drill.fen, frames, safe)}>
                  {t('drill.seePunish')}
                </button>
              )}
            </>
          )
        }
      >
        {said === null ? t('drill.capturar.ask', { san: san(move.san) }) : text()}
      </MoveBar>
    </>
  );
}

function Threat({ drill, onAnswer, next }: StageProps<ThreatDrill>) {
  const { t, san } = useI18n();
  const { settings } = useSettings();
  const [found, setFound] = useState<string | null>(null);
  const [given, setGiven] = useState(false);
  const [missed, setMissed] = useState<string | null>(null);
  const [syncKey, setSyncKey] = useState(0);
  // O tabuleiro finge que a pessoa passou a vez: quem move é o adversário.
  const passed = useMemo(() => passTurn(drill.fen)!, [drill]);
  const chess = useMemo(() => new Chess(passed), [passed]);
  const them = chess.turn() as Side;
  const me: Side = them === 'w' ? 'b' : 'w';
  const dests = useMemo(() => destsOf(chess), [chess]);
  const shown = found ?? (given ? drill.answer[0] : null);
  const fen = shown ? afterOf(passed, shown) : passed;

  const tryMove = (from: string, to: string) => {
    const answer = drill.answer.find((uci) => uci.startsWith(from + to));
    if (answer) {
      setFound(answer);
      setMissed(null);
      return onAnswer(true);
    }
    setMissed(to);
    setSyncKey((key) => key + 1);
    onAnswer(false);
  };

  const text = () => {
    const uci = shown!;
    const move = new Chess(passed).move(uciToMove(uci));
    const piece = move.captured ? t(`explain.the.${move.captured}` as MessageKey) : '';
    return `${t(`drill.ameaca.${drill.kind}`, { san: san(move.san), piece, square: move.to })} ${t('drill.ameaca.defence', { san: san(sanOf(drill.fen, drill.defence)) })}`;
  };

  return (
    <>
      <div className="play__board">
        <Board
          fen={fen}
          orientation={me}
          turn={fen.split(' ')[1] as Side}
          movable={shown ? undefined : them}
          dests={dests}
          syncKey={syncKey}
          verdict={shown ? (found ? { at: shown.slice(2, 4), ok: true } : null) : missed ? { at: missed, ok: false } : null}
          lastMove={shown ? [shown.slice(0, 2), shown.slice(2, 4)] : undefined}
          mate={new Chess(fen).isCheckmate()}
          coordinates={settings.coordinates}
          onMove={tryMove}
        />
      </div>
      <MoveBar
        side={me}
        kind={found ? 'right' : given ? 'info' : missed ? 'wrong' : undefined}
        title={given ? t('drill.ameaca.was', { san: san(sanOf(passed, drill.answer[0])) }) : undefined}
        actions={
          shown ? (
            next
          ) : (
            <button
              type="button"
              className="btn"
              onClick={() => {
                setGiven(true);
                onAnswer(false);
              }}
            >
              {t('learn.showAnswer')}
            </button>
          )
        }
      >
        {shown ? text() : t(missed ? 'drill.ameaca.try' : 'drill.ameaca.ask')}
      </MoveBar>
    </>
  );
}
