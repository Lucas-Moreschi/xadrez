import { useCallback, useEffect, useMemo, useState } from 'react';
import { DEFAULT_POSITION, validateFen } from 'chess.js';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { calibrationFor, isMeasured, MIN_ANCHORS, shownRating, useCalibrations } from '../bots/calibration';
import { BOTS, findBot, suggestBot } from '../bots/ladder';
import { BlindPanel } from '../components/BlindPanel';
import { Board, type BoardShape } from '../components/Board';
import { ClockFace } from '../components/ClockFace';
import { Gear } from '../components/Gear';
import { MoveList } from '../components/MoveList';
import { Piece, type PieceName } from '../components/Piece';
import { PromotionPicker } from '../components/PromotionPicker';
import { TIME_CONTROLS, categoryOf, timeControlLabel, type Side, type TimeCategory } from '../chess/clock';
import { destsOf, isPromotion, other, replay, type Outcome } from '../chess/game';
import { useI18n, type I18n } from '../i18n';
import { againstFriend, canAbort, isBlindfold, isUserTurn, undoPlies, type GameConfig } from '../play/botGame';
import { hangingPiece, materialOf } from '../play/material';
import { entryMoves, loadOpeningPlans, plannedMoves, type OpeningGroup, type OpeningPlan } from '../play/openingPlan';
import { isRated, rhythmOf, useBotGame, type EngineStatus } from '../play/useBotGame';
import { useProfile } from '../storage/profile';
import { useSettings } from '../storage/settings';

const PEEK_MS = 3000;
const PIECE_NAME: Record<string, PieceName> = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };
/** Os ritmos que qualquer um entende sem explicação; os outros abrem num toque. */
const isSimpleTime = (tc: (typeof TIME_CONTROLS)[number]) => tc.increment === 0 && [0, 5, 10, 30].includes(tc.minutes);
const CATEGORIES: TimeCategory[] = ['none', 'bullet', 'blitz', 'rapid', 'classical'];

export function outcomeText(i18n: I18n, outcome: Outcome, userColor?: Side) {
  const { t } = i18n;
  const headline =
    outcome.winner === null
      ? t('outcome.draw')
      : userColor === undefined
        ? t(outcome.winner === 'w' ? 'outcome.whiteWins' : 'outcome.blackWins')
        : t(outcome.winner === userColor ? 'outcome.win' : 'outcome.loss');
  return { headline, reason: t(`reason.${outcome.reason}`) };
}

/** Escolhe a abertura que o bot vai seguir e explica quem joga o quê. */
function OpeningField({ config, onChange }: { config: GameConfig; onChange: (config: GameConfig) => void }) {
  const { t, tx, san } = useI18n();
  const [groups, setGroups] = useState<OpeningGroup[]>([]);
  useEffect(() => {
    void loadOpeningPlans().then(setGroups);
  }, []);
  const { opening } = config;
  const pick = (id: string) => {
    const plan = groups.flatMap((group) => group.plans).find((item) => item.id === id);
    // Escolher uma abertura é, por padrão, para treinar contra ela: a pessoa fica com o outro lado.
    onChange(plan ? { ...config, opening: plan, color: other(plan.side), startFen: undefined } : { ...config, opening: undefined });
  };
  const entry = opening ? entryMoves(opening) : [];
  return (
    <div className="field">
      <label htmlFor="bot-opening">{t('setup.opening')}</label>
      <select id="bot-opening" className="select" value={opening?.id ?? ''} onChange={(event) => pick(event.target.value)}>
        <option value="">{t('setup.opening.any')}</option>
        {opening && !groups.some((group) => group.plans.some((plan) => plan.id === opening.id)) && <option value={opening.id}>{tx(opening.name)}</option>}
        {groups.map((group) => (
          <optgroup key={group.id} label={t(`setup.opening.${group.id}`)}>
            {group.plans.map((plan) => (
              <option key={plan.id} value={plan.id}>
                {tx(plan.name)}
              </option>
            ))}
          </optgroup>
        ))}
      </select>
      {opening && (
        <p className="field__note">
          {t(config.color === 'random' ? 'setup.opening.random' : config.color === opening.side ? 'setup.opening.with' : 'setup.opening.against')}
          {entry.length > 1 && ` ${t('setup.opening.entry', { moves: numbered(entry.map(san)) })}`}
        </p>
      )}
    </div>
  );
}

const numbered = (moves: readonly string[]) => moves.map((move, i) => (i % 2 === 0 ? `${i / 2 + 1}. ${move}` : move)).join(' ');

/** Durante a partida: a abertura combinada, e se a posição ainda está nela. */
function OpeningStatus({ plan, fen }: { plan: OpeningPlan; fen: string }) {
  const { t, tx } = useI18n();
  return (
    <p className="fineprint">
      {tx(plan.name)}. {t(plannedMoves(plan, fen).length > 0 ? 'play.opening.in' : 'play.opening.out')}
    </p>
  );
}

function SetupForm(props: {
  config: GameConfig;
  engineStatus: EngineStatus;
  onChange: (config: GameConfig) => void;
  onStart: () => void;
}) {
  const { t, tx } = useI18n();
  const { config, engineStatus, onChange, onStart } = props;
  const profile = useProfile();
  const calibrations = useCalibrations();
  const friend = config.opponent === 'friend';
  const rhythm = rhythmOf(config.timeControl);
  const calibration = calibrationFor(calibrations, rhythm);
  const mine = profile.bots[rhythm].n > 0 ? profile.bots[rhythm].r : ((rhythm !== 'classical' && profile.siteRatings?.[rhythm]) || profile.bots[rhythm].r);
  const suggested = suggestBot(mine - calibration.offset);
  const bot = findBot(config.bot);
  const [fen, setFen] = useState(config.startFen ?? '');
  const [allTimes, setAllTimes] = useState(() => !TIME_CONTROLS.some((tc) => tc.id === config.timeControl && isSimpleTime(tc)));
  const timeChip = (tc: (typeof TIME_CONTROLS)[number]) => (
    <label key={tc.id} className="chip">
      <input
        type="radio"
        name="time"
        checked={config.timeControl === tc.id}
        onChange={() => onChange({ ...config, timeControl: tc.id })}
      />
      <span>{tc.minutes === 0 ? t('time.none') : timeControlLabel(tc)}</span>
    </label>
  );
  const [more, setMore] = useState(Boolean(config.startFen || config.opening || config.blindfold));
  // Vindo de outra tela com abertura, posição ou modo às cegas já escolhidos, a pessoa precisa ver isso.
  useEffect(() => {
    if (config.startFen || config.opening || config.blindfold) setMore(true);
  }, [config.startFen, config.opening, config.blindfold]);
  const fenError = fen.trim() !== '' && !validateFen(fen.trim()).ok;

  // Sem bot escolhido (primeira vez, ou partida antiga): começa pelo indicado para o jogador.
  useEffect(() => {
    // Quem está nas primeiras lições e nunca jogou aqui começa com a ajuda ligada.
    const newcomer = profile.placedLevel === 0 && Object.values(profile.bots).every((item) => item.n === 0);
    if (!bot) onChange({ ...config, bot: suggested.id, assisted: newcomer || undefined });
  }, [bot]); // eslint-disable-line react-hooks/exhaustive-deps

  const colors: Array<{ value: GameConfig['color']; label: string }> = [
    { value: 'w', label: t('side.w') },
    { value: 'b', label: t('side.b') },
    { value: 'random', label: t('setup.color.random') },
  ];
  const unrated = friend ? null : bot?.max ? t('setup.unrated.max') : config.startFen ? t('setup.unrated.position') : config.opening ? t('setup.unrated.opening') : config.blindfold ? t('setup.unrated.blind') : config.assisted ? t('setup.unrated.assisted') : null;

  return (
    <form
      className="setup"
      onSubmit={(event) => {
        event.preventDefault();
        if (!fenError) onStart();
      }}
    >
      <h1 className="panel__title">{t('setup.title')}</h1>

      <fieldset className="field">
        <legend>{t('setup.opponent')}</legend>
        <div className="segmented">
          {(['bot', 'friend'] as const).map((value) => (
            <label key={value} className="segmented__option">
              <input type="radio" name="opponent" checked={friend === (value === 'friend')} onChange={() => onChange({ ...config, opponent: value })} />
              <span>{t(`setup.opponent.${value}`)}</span>
            </label>
          ))}
        </div>
      </fieldset>

      {!friend && (
        <fieldset className="field">
          <legend>{t('setup.bot')}</legend>
          {/* dezesseis adversários, duas fileiras de tabuleiro: dá para ver todos sem rolar */}
          <div className="bots">
            {BOTS.map((item) => (
              <label key={item.id} className="bots__casa" title={item.name}>
                <input type="radio" name="bot" checked={config.bot === item.id} onChange={() => onChange({ ...config, bot: item.id })} />
                <span aria-hidden="true">{item.max ? '★' : item.name[0]}</span>
                <small aria-hidden="true">{item.max ? '' : shownRating(item.rating, calibration)}</small>
                <span className="visually-hidden">
                  {item.name} {!item.max && shownRating(item.rating, calibration)}
                </span>
              </label>
            ))}
          </div>
          <p className="bots__escala" aria-hidden="true">
            <span>{t('setup.easier')}</span>
            <span>{t('setup.harder')}</span>
          </p>
          {bot && (
            <p key={bot.id} className="bots__ficha">
              <strong>
                {bot.name} {!bot.max && <span className="botlist__rating">{shownRating(bot.rating, calibration)}</span>}{' '}
                {bot.id === suggested.id && <span className="tag tag--best">{t('setup.suggested')}</span>}
              </strong>
              <span>{tx(bot.blurb)}</span>
            </p>
          )}
        </fieldset>
      )}

      {!friend && (
        <fieldset className="field">
          <legend>{t('setup.color')}</legend>
          <div className="segmented">
            {colors.map(({ value, label }) => (
              <label key={value} className="segmented__option">
                <input type="radio" name="color" checked={config.color === value} onChange={() => onChange({ ...config, color: value })} />
                <span>{label}</span>
              </label>
            ))}
          </div>
        </fieldset>
      )}

      {!friend && (
        <div className="field">
          <label className="switch">
            <input type="checkbox" checked={Boolean(config.assisted)} onChange={(event) => onChange({ ...config, assisted: event.target.checked || undefined })} />
            <span>{t('setup.assisted')}</span>
          </label>
          <p className="field__note">{t('setup.assistedHelp')}</p>
        </div>
      )}

      {friend && (
        <>
          {(['w', 'b'] as const).map((side) => (
            <label key={side} className="field" htmlFor={`friend-${side}`}>
              <span>{t(`setup.friend.${side}`)}</span>
              <input
                id={`friend-${side}`}
                className="input"
                value={config.names?.[side] ?? ''}
                maxLength={24}
                autoComplete="off"
                placeholder={t(`side.${side}`)}
                onChange={(event) => onChange({ ...config, names: { w: '', b: '', ...config.names, [side]: event.target.value } })}
              />
            </label>
          ))}
          <label className="switch">
            <input type="checkbox" checked={!config.fixedBoard} onChange={(event) => onChange({ ...config, fixedBoard: !event.target.checked || undefined })} />
            <span>{t('setup.rotate')}</span>
          </label>
        </>
      )}

      <fieldset className="field">
        <legend>{t('setup.time')}</legend>
        {allTimes ? (
          <div className="timegrid">
            {CATEGORIES.map((category) => (
              <div key={category} className="timegrid__row">
                {category !== 'none' && <span className="timegrid__label">{t(`time.${category}`)}</span>}
                <div className="timegrid__options">
                  {TIME_CONTROLS.filter((tc) => categoryOf(tc) === category).map(timeChip)}
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="timegrid__options">
            {TIME_CONTROLS.filter(isSimpleTime).map(timeChip)}
            <button type="button" className="linkbtn" onClick={() => setAllTimes(true)}>
              {t('setup.moreTimes')}
            </button>
          </div>
        )}
        <p className="field__note">{t(config.timeControl === 'none' ? 'setup.timeNone' : 'setup.timeHelp')}</p>
      </fieldset>

      <details className="field setup__mais" open={more} onToggle={(event) => setMore(event.currentTarget.open)}>
        <summary>{t('setup.more')}</summary>
        <div className="setup">
          {!friend && !config.startFen && <OpeningField config={config} onChange={onChange} />}

          {!friend && (
            <div className="field">
              <label className="switch">
                <input type="checkbox" checked={Boolean(config.blindfold)} onChange={(event) => onChange({ ...config, blindfold: event.target.checked || undefined })} />
                <span>{t('blind.option')}</span>
              </label>
              {config.blindfold && <p className="field__note">{t('blind.optionHelp')}</p>}
            </div>
          )}

          <div className="field">
            <label htmlFor="start-fen">{t('setup.position')}</label>
            <span className="field__note">{t('setup.positionHelp')}</span>
            <input
              id="start-fen"
              className="input"
              value={fen}
              spellCheck={false}
              placeholder="rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1"
              onChange={(event) => {
                const value = event.target.value;
                setFen(value);
                const clean = value.trim();
                onChange({ ...config, startFen: clean !== '' && validateFen(clean).ok && clean !== DEFAULT_POSITION ? clean : undefined });
              }}
            />
            {fenError && (
              <p className="notice notice--error" role="alert">
                {t('setup.positionInvalid')}
              </p>
            )}
          </div>
          {!friend && (
            <p className="fineprint">
              {isMeasured(calibrations, rhythm)
                ? t('setup.botNote.measured', { rhythm: t(`time.${rhythm}`), n: calibration.n })
                : rhythm === 'blitz'
                  ? t('setup.botNote')
                  : t(rhythm === 'classical' ? 'setup.botNote.classical' : 'setup.botNote.borrowed', { rhythm: t(`time.${rhythm}`), n: MIN_ANCHORS })}
            </p>
          )}
        </div>
      </details>

      {!friend && (
        <p className="field__note">
          {unrated ?? t('setup.rated', { rhythm: t(`time.${rhythm}`), n: mine })}
        </p>
      )}

      <div className="setup__start">
        <button type="submit" className="btn btn--primary btn--large" disabled={(!friend && engineStatus !== 'ready') || fenError}>
          {t('setup.start')}
        </button>
      </div>
      {!friend && engineStatus === 'loading' && <p className="field__note">{t('play.engineLoading')}</p>}
      {!friend && engineStatus === 'error' && (
        <p className="notice notice--error" role="alert">
          {t('play.engineError')}
        </p>
      )}
    </form>
  );
}

export function Play() {
  const i18n = useI18n();
  const profile = useProfile();
  const { t } = i18n;
  const { settings } = useSettings();
  const game = useBotGame();
  const { state, chess, engineStatus, thinking } = game;

  const [flipped, setFlipped] = useState(false);
  const [promotion, setPromotion] = useState<{ from: string; to: string } | null>(null);
  const [confirming, setConfirming] = useState<'resign' | 'draw' | null>(null);
  /** revendo um lance anterior: quantos lances estão no tabuleiro (null: posição atual) */
  const [seen, setSeen] = useState<number | null>(null);
  const [hint, setHint] = useState<{ ply: number; move: string; san: string } | null>(null);
  const [asking, setAsking] = useState<'hint' | 'draw' | null>(null);
  /** lance em que o bot recusou o empate */
  const [refused, setRefused] = useState<number | null>(null);
  const [syncKey, setSyncKey] = useState(0);

  const calibrations = useCalibrations();
  const location = useLocation();
  const navigate = useNavigate();

  // Vindo de outra tela com posição, abertura ou modo às cegas já escolhidos. Se há partida em andamento, a pessoa decide antes.
  const arrival = location.state as { fen?: string; opening?: string; blindfold?: boolean } | null;
  const arriving = Boolean(arrival && ((arrival.fen && validateFen(arrival.fen).ok) || arrival.opening || arrival.blindfold));
  const dismissArrival = () => navigate('/jogar', { replace: true, state: null });
  // Partida encerrada para dar lugar à nova: espera ela ser guardada e o rating acertado.
  const settling = state.phase === 'over' && !state.savedId && state.moves.length > 0;
  useEffect(() => {
    if (!arriving || !arrival || state.phase === 'playing' || settling) return;
    let alive = true;
    void (async () => {
      const plan = arrival.opening ? (await loadOpeningPlans()).flatMap((group) => group.plans).find((item) => item.id === arrival.opening) : undefined;
      if (!alive) return;
      const base: GameConfig = { ...state.config, opponent: 'bot', startFen: undefined, opening: undefined, blindfold: undefined };
      game.backToSetup();
      if (arrival.fen) game.configure({ ...base, startFen: arrival.fen });
      else if (plan) game.configure({ ...base, opening: plan, color: other(plan.side) });
      else if (arrival.blindfold) game.configure({ ...base, blindfold: true });
      dismissArrival();
    })();
    return () => {
      alive = false;
    };
  }, [location.key, state.phase, settling]); // eslint-disable-line react-hooks/exhaustive-deps

  const playing = state.phase === 'playing';
  const blind = playing && isBlindfold(state);
  const [peeking, setPeeking] = useState(false);
  useEffect(() => {
    if (!peeking) return;
    const timer = window.setTimeout(() => setPeeking(false), PEEK_MS);
    return () => window.clearTimeout(timer);
  }, [peeking]);
  const friend = againstFriend(state);
  const userTurn = isUserTurn(state);
  const rotating = friend && !state.config.fixedBoard;
  // Antes de começar, o tabuleiro já aparece do lado escolhido. Contra amigo, ele vira para quem está na vez, se a pessoa quiser.
  const userSide: Side = friend
    ? rotating
      ? (chess.turn() as Side)
      : 'w'
    : state.phase === 'setup'
      ? state.config.color === 'b'
        ? 'b'
        : 'w'
      : state.userColor;
  const bottom = flipped && !rotating ? other(userSide) : userSide;
  const top = other(bottom);
  const bot = game.bot;

  const dests = useMemo(() => (userTurn ? destsOf(chess) : undefined), [chess, userTurn]);
  const lastMove = useMemo<[string, string] | undefined>(() => {
    const last = chess.history({ verbose: true }).at(-1);
    return last ? [last.from, last.to] : undefined;
  }, [chess]);

  // Rever lances: só olha, a partida continua. Um lance novo volta para a posição atual.
  const ply = state.moves.length;
  useEffect(() => setSeen(null), [ply, state.phase]);
  const viewing = seen !== null && seen < ply && !blind;
  const shown = useMemo(() => (viewing ? replay(state.moves.slice(0, seen!), state.config.startFen) : chess), [viewing, seen, chess]); // eslint-disable-line react-hooks/exhaustive-deps
  const shownMove = shown.history({ verbose: true }).at(-1);
  const look = useCallback((to: number) => setSeen(to >= ply ? null : Math.max(0, to)), [ply]);
  useEffect(() => {
    if (state.phase === 'setup' || blind) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.target instanceof HTMLElement && /^(INPUT|TEXTAREA|SELECT)$/.test(event.target.tagName)) return;
      const at = seen ?? ply;
      if (event.key === 'ArrowLeft') look(at - 1);
      else if (event.key === 'ArrowRight') look(at + 1);
      else return;
      event.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [seen, ply, look, blind, state.phase]);

  const material = useMemo(() => materialOf(shown), [shown]);
  const assisted = playing && !friend && !blind && Boolean(state.config.assisted);
  const danger = useMemo(() => (assisted && userTurn ? hangingPiece(chess, state.userColor) : null), [assisted, userTurn, chess, state.userColor]);
  const hinted = assisted && hint?.ply === ply ? hint : null;
  const shapes = useMemo<BoardShape[]>(
    () => (viewing ? [] : [...(danger ? [{ at: danger.square, brush: 'red' as const }] : []), ...(hinted ? [{ at: hinted.move, brush: 'green' as const }] : [])]),
    [viewing, danger, hinted],
  );
  const askHint = async () => {
    setAsking('hint');
    try {
      const line = await game.consult();
      if (!line) return;
      const best = replay(state.moves, state.config.startFen).move({ from: line.move.slice(0, 2), to: line.move.slice(2, 4), promotion: line.move[4] });
      setHint({ ply, move: line.move.slice(0, 4), san: best.san });
    } catch {
      // sem motor não há dica; a partida segue
    } finally {
      setAsking(null);
    }
  };
  const askDraw = async () => {
    setAsking('draw');
    try {
      if (!(await game.offerDraw())) setRefused(ply);
    } catch {
      setRefused(ply);
    } finally {
      setAsking(null);
    }
  };

  const { move } = game;
  const onBoardMove = useCallback(
    (from: string, to: string) => {
      if (isPromotion(chess, from, to)) setPromotion({ from, to });
      else move(from, to);
    },
    [chess, move],
  );

  const cancelPromotion = useCallback(() => {
    setPromotion(null);
    setSyncKey((key) => key + 1); // devolve o peão para a casa de origem
  }, []);

  const startGame = () => {
    setFlipped(false);
    setConfirming(null);
    setRefused(null);
    setHint(null);
    game.start();
  };

  const playerName = (side: Side) => {
    if (friend) return state.config.names?.[side].trim() || t(`side.${side}`);
    if (side === userSide) return profile.name || t('play.you');
    if (!bot) return '';
    return bot.max ? bot.name : `${bot.name} (${shownRating(bot.rating, calibrationFor(calibrations, rhythmOf(state.config.timeControl)))})`;
  };

  const strip = (side: Side) => (
    <div className={`strip${playing && chess.turn() === side ? ' strip--turn' : ''}`}>
      <Piece name="king" side={side} className="strip__king" />
      <span className="strip__name">{playerName(side)}</span>
      {!friend && side !== userSide && thinking && <span className="strip__status">{t('play.thinking')}</span>}
      {playing && (friend ? chess.turn() === side : side === userSide) && (
        <span className="strip__status strip__status--you">
          {friend ? (
            t('bar.turnNow')
          ) : (
            <>
              <span className="strip__long">{t(chess.turn() === side ? `bar.turn.${side}` : `bar.with.${side}`)}</span>
              <span className="strip__short">{t(chess.turn() === side ? 'bar.turnShort' : `side.${side}`)}</span>
            </>
          )}
        </span>
      )}
      {state.phase !== 'setup' && !blind && (
        <span className="strip__taken">
          {material.taken[side].map((type, i) => (
            <Piece key={i} name={PIECE_NAME[type]} side={other(side)} className="strip__piece" />
          ))}
          {(side === 'w' ? material.diff : -material.diff) > 0 && <span aria-label={t('play.ahead', { n: Math.abs(material.diff) })}>+{Math.abs(material.diff)}</span>}
        </span>
      )}
      {state.clock && <ClockFace clock={state.clock} side={side} />}
    </div>
  );

  const outcome = state.outcome ? outcomeText(i18n, state.outcome, friend ? undefined : state.userColor) : null;
  const rating = state.rating;
  const canUndo = undoPlies(state) > 0;

  return (
    <div className={`play play--jogo${state.phase === 'setup' ? ' play--setup' : ''}`}>
      <section className="play__stage">
        {strip(top)}
        <div className="play__board">
          <Board
            fen={shown.fen()}
            orientation={bottom}
            turn={shown.turn()}
            movable={playing && !viewing ? (friend ? (chess.turn() as Side) : state.userColor) : undefined}
            dests={dests}
            lastMove={viewing ? (shownMove ? [shownMove.from, shownMove.to] : undefined) : lastMove}
            check={shown.inCheck()}
            mate={shown.isCheckmate()}
            shapes={shapes}
            coordinates={settings.coordinates}
            syncKey={syncKey}
            blind={blind && !peeking}
            intro={playing && !friend ? state.userColor : undefined}
            onMove={onBoardMove}
          />
          {promotion && (
            <PromotionPicker
              side={friend ? (chess.turn() as Side) : state.userColor}
              onCancel={cancelPromotion}
              onPick={(piece) => {
                setPromotion(null);
                move(promotion.from, promotion.to, piece);
              }}
            />
          )}
        </div>
        {strip(bottom)}
      </section>

      <aside className="panel">
        {state.phase === 'setup' ? (
          <SetupForm key={location.key} config={state.config} engineStatus={engineStatus} onChange={game.configure} onStart={startGame} />
        ) : (
          <>
            {playing && arriving && (
              <div className="callout" role="alert">
                <p>{t('play.arrival')}</p>
                <button type="button" className="btn btn--primary" onClick={dismissArrival}>
                  {t('play.arrivalKeep')}
                </button>
                <button type="button" className="btn" onClick={canAbort(state) ? game.abort : game.resign}>
                  {t(canAbort(state) ? 'play.arrivalAbort' : 'play.arrivalResign')}
                </button>
              </div>
            )}

            {outcome && (
              <div className="result" role="status">
                <h1 className="result__headline">{outcome.headline}</h1>
                <p className="result__reason">{outcome.reason}</p>
                {rating && (
                  <p className="result__rating">
                    {t('play.ratingChange', { rhythm: t(`time.${rating.rhythm}`), before: rating.before, after: rating.after })}{' '}
                    <strong className={`delta delta--${rating.after >= rating.before ? 'up' : 'down'}`}>
                      {rating.after >= rating.before ? '+' : '−'}
                      {Math.abs(rating.after - rating.before)}
                    </strong>
                  </p>
                )}
                {isBlindfold(state) && state.moves.length > 0 && <p className="field__note">{state.peeks ? `${i18n.count('blind.peeks', state.peeks)}.` : t('blind.noPeeks')}</p>}
                {!rating && !friend && state.savedId && <p className="field__note">{t('play.unrated')}</p>}
                <div className="result__actions">
                  <button type="button" className="btn btn--primary" onClick={startGame}>
                    {t('play.again')}
                  </button>
                  {state.savedId && (
                    <Link className="btn" to={`/partidas/${state.savedId}`}>
                      {t('play.review')}
                    </Link>
                  )}
                  <button type="button" className="btn btn--quiet" onClick={game.backToSetup}>
                    {t('play.change')}
                  </button>
                </div>
              </div>
            )}

            {playing && !friend && state.config.opening && <OpeningStatus plan={state.config.opening} fen={chess.fen()} />}

            {blind && (
              <BlindPanel
                chess={chess}
                userTurn={userTurn}
                peeking={peeking}
                peeks={state.peeks ?? 0}
                onMove={move}
                onPeek={() => {
                  game.peek();
                  setPeeking(true);
                }}
              />
            )}

            <div className="panel__topo">
              <h2 className="report__title">{t('moves.title')}</h2>
              <Gear />
            </div>
            <MoveList moves={state.moves} current={viewing ? seen! : ply} onSelect={blind ? undefined : look} />
            {viewing && (
              <button type="button" className="btn" onClick={() => setSeen(null)}>
                {t(playing ? 'play.backToNow' : 'play.backToEnd')}
              </button>
            )}

            {assisted && userTurn && (danger || hinted) && (
              <div role="status">
                {danger && <p className="field__note">{t('play.danger', { piece: t(`piece.${danger.type as 'q'}`), square: danger.square })}</p>}
                {hinted && <p className="field__note">{t('play.hintMove', { move: i18n.san(hinted.san) })}</p>}
              </div>
            )}

            {engineStatus === 'error' && (
              <p className="notice notice--error" role="alert">
                {t('play.engineError')}
              </p>
            )}

            {playing &&
              (confirming ? (
                <div className="actions actions--confirm">
                  <p>{t(confirming === 'draw' ? 'play.drawQuestion' : 'play.resignQuestion')}</p>
                  <button
                    type="button"
                    className="btn btn--danger"
                    onClick={() => {
                      setConfirming(null);
                      if (confirming === 'draw') game.agreeDraw();
                      else game.resign();
                    }}
                  >
                    {t(confirming === 'draw' ? 'play.drawYes' : 'play.resignYes')}
                  </button>
                  <button type="button" className="btn" onClick={() => setConfirming(null)}>
                    {t('play.resignNo')}
                  </button>
                </div>
              ) : (
                <div className="actions">
                  {assisted && (
                    <button type="button" className="btn" onClick={() => void askHint()} disabled={!userTurn || viewing || asking !== null}>
                      {t(asking === 'hint' ? 'play.hintWait' : 'play.hint')}
                    </button>
                  )}
                  {state.clock === null && (
                    <button type="button" className="btn" onClick={game.undo} disabled={!canUndo || viewing}>
                      {t('play.undo')}
                    </button>
                  )}
                  {!rotating && (
                    <button type="button" className="btn" onClick={() => setFlipped((value) => !value)}>
                      {t('play.flip')}
                    </button>
                  )}
                  {friend && (
                    <button type="button" className="btn" onClick={() => game.fixBoard(rotating)}>
                      {t(rotating ? 'play.rotateStop' : 'play.rotateStart')}
                    </button>
                  )}
                  {ply > 0 && (
                    <button type="button" className="btn" onClick={() => (friend ? setConfirming('draw') : void askDraw())} disabled={!friend && (!userTurn || asking !== null || (refused !== null && ply < refused + 10))}>
                      {t(friend ? 'play.drawAgree' : 'play.drawOffer')}
                    </button>
                  )}
                  {canAbort(state) ? (
                    <button type="button" className="btn btn--quiet-danger" onClick={game.abort}>
                      {t('play.abort')}
                    </button>
                  ) : (
                    <button type="button" className="btn btn--quiet-danger" onClick={() => setConfirming('resign')}>
                      {t('play.resign')}
                    </button>
                  )}
                  {refused === ply && bot && <p className="field__note" role="status">{t('play.drawRefused', { name: bot.name })}</p>}
                  {state.clock === null && canUndo && isRated(state, bot) && <p className="field__note">{t('play.undoNote')}</p>}
                </div>
              ))}
          </>
        )}
      </aside>
    </div>
  );
}
