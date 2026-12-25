import { useCallback, useEffect, useMemo, useState } from 'react';
import { DEFAULT_POSITION } from 'chess.js';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { isError, MOVE_CLASSES } from '../analysis/review';
import { useAnalysisQueue } from '../analysis/runner';
import { calibrationFor, isMeasured, MIN_ANCHORS, shownRating, useCalibrations } from '../bots/calibration';
import { BOTS, findBot, suggestBot } from '../bots/ladder';
import { BlindPanel } from '../components/BlindPanel';
import { Board, type BoardShape } from '../components/Board';
import { ClockFace } from '../components/ClockFace';
import { Gear } from '../components/Gear';
import { More } from '../components/More';
import { MoveList } from '../components/MoveList';
import { Piece, type PieceName } from '../components/Piece';
import { PromotionPicker } from '../components/PromotionPicker';
import { TIME_CONTROLS, categoryOf, timeControlLabel, type Side, type TimeCategory } from '../chess/clock';
import { destsOf, isPromotion, other, replay, uciToMove, type Outcome } from '../chess/game';
import { positionProblem } from '../chess/position';
import { useI18n, type I18n } from '../i18n';
import { againstFriend, canAbort, isBlindfold, isUserTurn, undoPlies, type GameConfig } from '../play/botGame';
import { GUIDED_GAME, tipFor } from '../play/guide';
import { dangerOf, sayText, whyMove, type Say } from '../play/hint';
import { allowsMate, givesAway, materialOf } from '../play/material';
import { entryMoves, loadOpeningPlans, plannedMoves, type OpeningGroup, type OpeningPlan } from '../play/openingPlan';
import { botRatingOf, isRated, rhythmOf, useBotGame, type EngineStatus } from '../play/useBotGame';
import { getGame, listGames, type SavedGame } from '../storage/games';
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
  onGuided: () => void;
  onRetry: () => void;
}) {
  const { t, tx } = useI18n();
  const { config, engineStatus, onChange, onStart, onGuided, onRetry } = props;
  const profile = useProfile();
  const calibrations = useCalibrations();
  const friend = config.opponent === 'friend';
  const rhythm = rhythmOf(config.timeControl);
  const calibration = calibrationFor(calibrations, rhythm);
  const untimed = config.timeControl === 'none';
  const mine = botRatingOf(profile, config.timeControl).r;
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
  const fenError = fen.trim() === '' ? null : positionProblem(fen);
  // Quem nunca jogou aqui vê o convite para a partida guiada.
  const [first, setFirst] = useState(false);
  useEffect(() => {
    if ((profile.placedLevel ?? 0) > 0 || profile.siteRatings) return setFirst(false);
    let alive = true;
    void listGames().then((games) => alive && setFirst(!games.some((game) => game.source === 'bot')), () => undefined);
    return () => {
      alive = false;
    };
  }, [profile.placedLevel, profile.siteRatings]);

  // Sem bot escolhido (primeira vez, ou partida antiga): começa pelo indicado para o jogador.
  useEffect(() => {
    // Quem está nas primeiras lições e nunca jogou aqui começa com a ajuda ligada.
    const newcomer = profile.placedLevel === 0 && !profile.untimed?.n && Object.values(profile.bots).every((item) => item.n === 0);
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
      {first && !friend && (
        <div className="recado">
          <p>{t('guide.startHelp')}</p>
          <button type="button" className="btn" onClick={onGuided}>
            {t('guide.start')}
          </button>
        </div>
      )}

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
        <p className="field__note">{untimed ? t('setup.timeNone') : `${t('setup.timeHelp')} ${t('setup.clockRuns')}`}</p>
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
                onChange({ ...config, startFen: clean !== '' && positionProblem(clean) === null && clean !== DEFAULT_POSITION ? clean : undefined });
              }}
            />
            {fenError && (
              <p className="notice notice--error" role="alert">
                {t(`setup.position.${fenError}`)}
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
          {unrated ?? (untimed ? t('setup.ratedUntimed', { n: mine }) : t('setup.rated', { rhythm: t(`time.${rhythm}`), n: mine }))}
        </p>
      )}

      <div className="setup__start">
        <button type="submit" className="btn btn--primary btn--large" disabled={(!friend && engineStatus !== 'ready') || fenError !== null}>
          {t('setup.start')}
        </button>
      </div>
      {!friend && engineStatus === 'loading' && <p className="field__note">{t('play.engineWait')}</p>}
      {!friend && engineStatus === 'error' && <EngineFailed onRetry={onRetry} />}
    </form>
  );
}

/** No celular baixo o aviso nasce abaixo da dobra: rola só o que falta para ele e os botões aparecerem. */
const reveal = (node: HTMLElement | null) => node?.scrollIntoView({ block: 'nearest' });

function EngineFailed({ onRetry }: { onRetry: () => void }) {
  const { t } = useI18n();
  return (
    <div className="notice notice--error recado__erro" role="alert">
      <p>{t('play.engineFailed')}</p>
      <button type="button" className="btn" onClick={onRetry}>
        {t('retry.again')}
      </button>
    </div>
  );
}

/** Não coube no aparelho: dá para tentar de novo ou levar a partida em texto. */
function Unsaved({ game, onRetry }: { game: SavedGame; onRetry: () => void }) {
  const { t } = useI18n();
  const [copied, setCopied] = useState<boolean | null>(null);
  return (
    <div className="notice notice--error recado__erro" role="alert">
      <p>{t('play.unsaved')}</p>
      <div className="actions">
        <button type="button" className="btn" onClick={onRetry}>
          {t('retry.again')}
        </button>
        <button type="button" className="btn" onClick={() => void navigator.clipboard.writeText(game.pgn).then(() => setCopied(true), () => setCopied(false))}>
          {t(copied ? 'viewer.copied' : 'play.copyPgn')}
        </button>
      </div>
      {copied === false && <p>{t('copy.failed')}</p>}
    </div>
  );
}

/** Fim da partida: o botão principal leva aos erros, que é onde se aprende. Só aparece o número depois da análise. */
function ReviewLink({ id }: { id: string }) {
  const { t, count } = useI18n();
  const queue = useAnalysisQueue();
  const [errors, setErrors] = useState<number | null>(null);
  useEffect(() => {
    let alive = true;
    getGame(id).then(
      (game) => {
        const counts = game?.userColor && game.digest?.counts?.[game.userColor];
        if (alive) setErrors(counts ? MOVE_CLASSES.reduce((sum, kind) => sum + (isError(kind) ? (counts[kind] ?? 0) : 0), 0) : null);
      },
      () => undefined,
    );
    return () => {
      alive = false;
    };
  }, [id, queue.version]);
  const working = errors === null && (queue.current?.gameId === id || queue.pending.includes(id));
  return (
    <>
      <Link className="btn btn--primary" to={`/partidas/${id}`}>
        {errors ? count('over.mistakes', errors) : t('over.review')}
      </Link>
      {(working || errors === 0) && (
        <p className="field__note result__nota" role="status">
          {t(working ? 'over.analyzing' : 'over.clean')}
        </p>
      )}
    </>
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
  /** a dica vem em duas etapas: primeiro qual peça olhar, depois o lance e o motivo */
  const [hint, setHint] = useState<{ ply: number; from: string; to: string; san: string; piece: string; why: Say; open: boolean } | 'failed' | null>(null);
  /** lance que entrega uma peça, esperando a pessoa confirmar */
  const [careful, setCareful] = useState<{ ply: number; from: string; to: string; promotion?: string; fen: string; why: Say; at?: string } | null>(null);
  const [asking, setAsking] = useState<'hint' | 'draw' | null>(null);
  /** lance em que o bot recusou o empate */
  const [refused, setRefused] = useState<number | null>(null);
  const [syncKey, setSyncKey] = useState(0);

  const calibrations = useCalibrations();
  const location = useLocation();
  const navigate = useNavigate();

  // Vindo de outra tela com posição, abertura ou modo às cegas já escolhidos, ou com a partida guiada pedida.
  // Se há partida em andamento, a pessoa decide antes.
  const arrival = location.state as { fen?: string; opening?: string; blindfold?: boolean } | null;
  const guided = new URLSearchParams(location.search).get('guiada') === '1';
  const arriving = guided || Boolean(arrival && ((arrival.fen && positionProblem(arrival.fen) === null) || arrival.opening || arrival.blindfold));
  const dismissArrival = () => navigate('/jogar', { replace: true, state: null });
  const guidedNow = state.phase === 'playing' && Boolean(state.config.guided);
  // Partida encerrada para dar lugar à nova: espera ela ser guardada e o rating acertado.
  const settling = state.phase === 'over' && !state.savedId && state.moves.length > 0 && !game.unsaved;
  const mine = game.owner === 'me';
  useEffect(() => {
    if (!arriving || !mine) return;
    if (guided && guidedNow) {
      dismissArrival(); // voltou pelo atalho: a partida guiada continua de onde estava
      return;
    }
    if (state.phase === 'playing' || settling) return;
    if (guided) {
      startGame(GUIDED_GAME);
      dismissArrival();
      return;
    }
    let alive = true;
    void (async () => {
      const plan = arrival?.opening ? (await loadOpeningPlans()).flatMap((group) => group.plans).find((item) => item.id === arrival.opening) : undefined;
      if (!alive) return;
      const base: GameConfig = { ...state.config, guided: undefined, opponent: 'bot', startFen: undefined, opening: undefined, blindfold: undefined };
      game.backToSetup();
      if (arrival?.fen) game.configure({ ...base, startFen: arrival.fen });
      else if (plan) game.configure({ ...base, opening: plan, color: other(plan.side) });
      else if (arrival?.blindfold) game.configure({ ...base, blindfold: true });
      dismissArrival();
    })();
    return () => {
      alive = false;
    };
  }, [location.key, location.search, state.phase, settling, mine]); // eslint-disable-line react-hooks/exhaustive-deps

  const playing = state.phase === 'playing';
  const blind = playing && isBlindfold(state);
  const [peeking, setPeeking] = useState(false);
  useEffect(() => {
    if (!peeking) return;
    const timer = window.setTimeout(() => setPeeking(false), PEEK_MS);
    return () => window.clearTimeout(timer);
  }, [peeking]);
  const friend = againstFriend(state);
  const userTurn = isUserTurn(state) && mine;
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
  useEffect(() => {
    setSeen(null);
    // O tempo acabou ou a posição mudou: a escolha que estava aberta não vale mais.
    setPromotion(null);
    setCareful(null);
  }, [ply, state.phase]);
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
  const watch = assisted && userTurn && !viewing && !careful;
  const danger = useMemo(() => (assisted && userTurn ? dangerOf(chess, state.userColor) : null), [assisted, userTurn, chess, state.userColor]);
  const hinted = assisted && hint !== 'failed' && hint?.ply === ply ? hint : null;
  const tip = useMemo(() => {
    const found = state.config.guided && userTurn ? tipFor(chess, state.userColor, state.closedTips) : null;
    // Peça em perigo passa na frente de quase tudo.
    return danger && found && found.id !== 'mate' && found.id !== 'check' ? null : found;
  }, [state.config.guided, userTurn, chess, state.userColor, state.closedTips, danger]);
  const shapes = useMemo<BoardShape[]>(() => {
    if (careful) return careful.at ? [{ at: careful.at, brush: 'red' }] : [];
    if (!watch) return [];
    return [
      ...(danger ? [{ at: danger.from + danger.square, brush: 'red' as const }] : []),
      ...(hinted ? [{ at: hinted.open ? hinted.from + hinted.to : hinted.from, brush: 'green' as const }] : tip?.at ? [{ at: tip.at, brush: 'green' as const }] : []),
    ];
  }, [careful, watch, danger, hinted, tip]);
  const askHint = async () => {
    if (hinted) return setHint({ ...hinted, open: true });
    setAsking('hint');
    try {
      const line = await game.consult();
      if (!line) return;
      const now = replay(state.moves, state.config.startFen);
      const why = whyMove(now, line.move, line.mate);
      const best = now.move(uciToMove(line.move));
      setHint({ ply, from: best.from, to: best.to, san: best.san, piece: best.piece, why, open: false });
    } catch {
      setHint('failed');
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
  /** Com ajuda, um lance que entrega uma peça (ou deixa levar mate) pede confirmação antes de valer. */
  const tryMove = useCallback(
    (from: string, to: string, promotion?: string) => {
      const input = { from, to, promotion };
      const mated = assisted && allowsMate(chess, input);
      const given = assisted && !mated ? givesAway(chess, input) : null;
      if (!mated && !given) return move(from, to, promotion);
      const after = replay(state.moves, state.config.startFen);
      const made = i18n.san(after.move(input).san);
      const why: Say = given
        ? { key: 'careful.piece', data: { move: made, by: `the:${given.by}`, from: given.from, piece: `your:${given.type}`, square: given.square } }
        : { key: 'careful.mate', data: { move: made } };
      setCareful({ ply, from, to, promotion, fen: after.fen(), why, at: given ? given.from + given.square : undefined });
    },
    [assisted, chess, move, state.moves, state.config.startFen, i18n, ply],
  );
  const onBoardMove = useCallback(
    (from: string, to: string) => {
      if (isPromotion(chess, from, to)) setPromotion({ from, to });
      else tryMove(from, to);
    },
    [chess, tryMove],
  );
  const takeBack = () => {
    setCareful(null);
    setSyncKey((key) => key + 1);
  };

  const cancelPromotion = useCallback(() => {
    setPromotion(null);
    setSyncKey((key) => key + 1); // devolve o peão para a casa de origem
  }, []);

  const startGame = (config?: GameConfig) => {
    setFlipped(false);
    setConfirming(null);
    setRefused(null);
    setHint(null);
    game.start(config);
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
  const elsewhere = playing && game.owner === 'other';
  const waitingBot = playing && !friend && !userTurn && mine;

  /** o que se usa pouco: no computador fica junto dos outros botões, no celular dentro de "Opções" */
  const extras = (
    <>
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
    </>
  );
  const at = viewing ? seen! : ply;

  return (
    <div className={`play play--jogo${state.phase === 'setup' ? ' play--setup' : ''}`}>
      <section className="play__stage">
        {strip(top)}
        <div className="play__board">
          <Board
            // no celular ele fica escondido na escolha da partida: nasce de novo ao começar, já com o tamanho certo para as setas
            key={state.phase === 'setup' ? 'setup' : 'game'}
            fen={careful?.fen ?? shown.fen()}
            orientation={bottom}
            turn={careful ? other(state.userColor) : shown.turn()}
            movable={playing && mine && !viewing && !careful ? (friend ? (chess.turn() as Side) : state.userColor) : undefined}
            dests={dests}
            lastMove={careful ? [careful.from, careful.to] : viewing ? (shownMove ? [shownMove.from, shownMove.to] : undefined) : lastMove}
            check={!careful && shown.inCheck()}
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
                tryMove(promotion.from, promotion.to, piece);
              }}
            />
          )}
        </div>
        {strip(bottom)}
      </section>

      <aside className="panel">
        {state.phase === 'setup' ? (
          <SetupForm key={location.key} config={state.config} engineStatus={engineStatus} onChange={game.configure} onStart={() => startGame()} onGuided={() => startGame(GUIDED_GAME)} onRetry={game.retryEngine} />
        ) : (
          <>
            {elsewhere && (
              <div className="recado" role="alert">
                <p>
                  <strong>{t('play.elsewhere')}</strong> {t('play.elsewhereHelp')}
                </p>
                <button type="button" className="btn btn--primary" onClick={game.takeOver}>
                  {t('play.takeOver')}
                </button>
              </div>
            )}

            {playing && arriving && mine && !(guided && guidedNow) && (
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

            {careful && (
              <div className="recado recado--cuidado" role="alert" ref={reveal}>
                <p>
                  <strong>{t('careful.title')}</strong> {sayText(i18n, careful.why)}
                </p>
                <div className="actions">
                  <button type="button" className="btn btn--primary" onClick={takeBack}>
                    {t('careful.back')}
                  </button>
                  <button type="button" className="btn" onClick={() => move(careful.from, careful.to, careful.promotion)}>
                    {t('careful.go')}
                  </button>
                </div>
              </div>
            )}

            {watch && (tip || danger || hinted || hint === 'failed') && (
              <div className={`recado${danger && !hinted ? ' recado--cuidado' : ''}`} role="status">
                {hinted ? (
                  <p>
                    {hinted.open
                      ? t('hint.move', { move: i18n.san(hinted.san), why: sayText(i18n, hinted.why) })
                      : sayText(i18n, { key: 'hint.look', data: { piece: `your:${hinted.piece}`, square: hinted.from } })}
                  </p>
                ) : danger && !tip ? (
                  <p>
                    {sayText(i18n, danger.warn)} {sayText(i18n, danger.advice)}
                  </p>
                ) : tip ? (
                  <p>{t(`guide.${tip.id}`)}</p>
                ) : (
                  <p>{t('hint.failed')}</p>
                )}
                {tip && !hinted && (
                  <div className="recado__botoes">
                    <button type="button" className="btn" onClick={() => game.closeTip(tip.id)}>
                      {t('guide.close')}
                    </button>
                    <button type="button" className="linkbtn" onClick={() => game.closeTip('all')}>
                      {t('guide.off')}
                    </button>
                  </div>
                )}
              </div>
            )}

            {outcome && (
              <div className="result" role="status">
                <h1 className="result__headline">{outcome.headline}</h1>
                <p className="result__reason">{outcome.reason}</p>
                {rating && (
                  <p className="result__rating">
                    {rating.rhythm === 'none' ? t('play.ratingUntimed', { before: rating.before, after: rating.after }) : t('play.ratingChange', { rhythm: t(`time.${rating.rhythm}`), before: rating.before, after: rating.after })}{' '}
                    <strong className={`delta delta--${rating.after >= rating.before ? 'up' : 'down'}`}>
                      {rating.after >= rating.before ? '+' : '−'}
                      {Math.abs(rating.after - rating.before)}
                    </strong>
                  </p>
                )}
                {isBlindfold(state) && state.moves.length > 0 && <p className="field__note">{state.peeks ? `${i18n.count('blind.peeks', state.peeks)}.` : t('blind.noPeeks')}</p>}
                {state.config.guided ? <p>{t('guide.over')}</p> : !rating && !friend && state.savedId && <p className="field__note">{t('play.unrated')}</p>}
                {game.unsaved && <Unsaved game={game.unsaved} onRetry={game.retrySave} />}
                <div className="result__actions">
                  {state.savedId && <ReviewLink id={state.savedId} />}
                  <button type="button" className={`btn${state.savedId ? '' : ' btn--primary'}`} onClick={() => startGame()} disabled={!mine || settling}>
                    {t('play.again')}
                  </button>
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
            <MoveList moves={state.moves} current={at} onSelect={blind ? undefined : look} />
            {viewing && (
              <button type="button" className="btn" onClick={() => setSeen(null)}>
                {t(playing ? 'play.backToNow' : 'play.backToEnd')}
              </button>
            )}

            {waitingBot && engineStatus === 'loading' && <p className="field__note">{t('play.engineWait')}</p>}
            {!friend && engineStatus === 'error' && playing && <EngineFailed onRetry={game.retryEngine} />}

            {playing &&
              mine &&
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
                <div className="actions jogo__acoes">
                  {assisted && (
                    <button type="button" className="btn" onClick={() => void askHint()} disabled={!watch || asking !== null || hinted?.open}>
                      {t(asking === 'hint' ? 'play.hintWait' : hinted && !hinted.open ? 'hint.show' : 'play.hint')}
                    </button>
                  )}
                  {state.clock === null && (
                    <button type="button" className="btn" onClick={game.undo} disabled={!canUndo || viewing || careful !== null}>
                      {t('play.undo')}
                    </button>
                  )}
                  {extras}
                  {refused === ply && bot && <p className="field__note" role="status">{t('play.drawRefused', { name: bot.name })}</p>}
                  {state.clock === null && canUndo && isRated(state, bot) && <p className="field__note">{t('play.undoNote')}</p>}
                </div>
              ))}
            {/* no celular, presa embaixo da tela */}
            {!outcome && !careful && !confirming && !elsewhere && (
              <div className="jogo__barra">
                {playing && mine && (
                  <More label={t('painel.open')}>
                    {state.clock === null && (
                      <button type="button" className="btn" onClick={game.undo} disabled={!canUndo || viewing}>
                        {t('play.undo')}
                      </button>
                    )}
                    {extras}
                  </More>
                )}
                {assisted && (
                  <button type="button" className="btn" onClick={() => void askHint()} disabled={!watch || asking !== null || hinted?.open}>
                    {t(asking === 'hint' ? 'play.hintWait' : hinted && !hinted.open ? 'hint.show' : 'play.hint')}
                  </button>
                )}
                {!blind && (
                  <>
                    <button type="button" className="btn jogo__seta" onClick={() => look(at - 1)} disabled={at === 0} aria-label={t('viewer.prev')}>
                      ‹
                    </button>
                    <button type="button" className="btn jogo__seta" onClick={() => look(at + 1)} disabled={at >= ply} aria-label={t('viewer.next')}>
                      ›
                    </button>
                  </>
                )}
              </div>
            )}
          </>
        )}
      </aside>
    </div>
  );
}
