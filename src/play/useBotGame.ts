import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { analysisQueue } from '../analysis/runner';
import { calibrationFor, loadCalibrations, recordAnchor, shownRating } from '../bots/calibration';
import { candidateWin } from '../bots/brain';
import { findBot, type Bot } from '../bots/ladder';
import { chooseBotMove, thinkTime } from '../bots/play';
import { categoryOf, findTimeControl, timeLeft, type Side } from '../chess/clock';
import { uciToMove } from '../chess/game';
import { buildPgn, pgnDate } from '../chess/pgn';
import { getEngine } from '../engine/uci';
import { translate } from '../i18n';
import { logActivity } from '../progress/day';
import { playMove, playSound } from '../sound';
import { saveGame, type SavedGame } from '../storage/games';
import { loadProfile, updateProfile } from '../storage/profile';
import { useSettings } from '../storage/settings';
import { nextRating } from '../train/rating';
import { pickPlanned } from './openingPlan';
import {
  againstFriend,
  botGameReducer,
  persistBotGame,
  positionOf,
  restoreBotGame,
  sideToMove,
  type BotGameState,
  type GameConfig,
  type RatingChange,
} from './botGame';

/** O bot só pensa em empate depois de dez lances de cada um, e só aceita se não estiver melhor. */
const DRAW_PLIES = 20;
const DRAW_WIN = 45;

export type EngineStatus = 'loading' | 'ready' | 'error';

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** A partida vale rating? Só contra bot com rating, da posição inicial, sem abertura combinada, com as peças à vista, sem ajuda e sem voltar lance. */
export function isRated(state: Pick<BotGameState, 'config' | 'undone'>, bot: Bot | undefined): boolean {
  return state.config.opponent !== 'friend' && bot !== undefined && !bot.max && !state.config.startFen && !state.config.opening && !state.config.blindfold && !state.config.assisted && !state.undone;
}

export const rhythmOf = (timeControl: string): RatingChange['rhythm'] => {
  const category = categoryOf(findTimeControl(timeControl));
  return category === 'none' ? 'rapid' : category;
};

/** Atualiza o rating do jogador contra bots e, se ele tem rating conhecido no Chess.com, a calibração dos bots. */
async function applyRating(state: BotGameState, bot: Bot): Promise<RatingChange> {
  const rhythm = rhythmOf(state.config.timeControl);
  const [profile, calibrations] = await Promise.all([loadProfile(), loadCalibrations()]);
  const botRating = shownRating(bot.rating, calibrationFor(calibrations, rhythm));
  const winner = state.outcome!.winner;
  const score = winner === null ? 0.5 : winner === state.userColor ? 1 : 0;
  // Primeira partida no ritmo: parte do rating que a pessoa tem no Chess.com, se soubermos.
  const site = rhythm === 'classical' ? undefined : profile.siteRatings?.[rhythm];
  const current = profile.bots[rhythm].n === 0 && site ? { r: site, n: 0 } : profile.bots[rhythm];
  const next = nextRating(current, botRating, score);
  await updateProfile((latest) => ({ bots: { ...latest.bots, [rhythm]: next.rating } }));
  // Sem relógio a partida conta como rápida no rating, mas não serve para medir o bot nesse ritmo.
  if (site && rhythm !== 'classical' && state.clock) await recordAnchor(rhythm, site, bot.rating, score);
  return { rhythm, before: current.r, after: next.rating.r, botRating };
}

function toSavedGame(state: BotGameState, names: { you: string; white: string; black: string }, bot: Bot | undefined, botRating?: number): SavedGame {
  const tc = findTimeControl(state.config.timeControl);
  const friend = againstFriend(state);
  const opponent = bot?.name ?? '?';
  const white = friend ? names.white : state.userColor === 'w' ? names.you : opponent;
  const black = friend ? names.black : state.userColor === 'w' ? opponent : names.you;
  const result = state.outcome!.result;
  const date = pgnDate(state.startedAt);
  const pgn = buildPgn(state.moves, {
    ...(state.config.startFen ? { FEN: state.config.startFen } : {}),
    Event: friend ? 'Partida entre amigos' : 'Partida contra bot',
    Site: 'Xadrez (app)',
    Date: date,
    Round: '-',
    White: white,
    Black: black,
    Result: result,
    TimeControl: tc.minutes === 0 ? '-' : `${tc.minutes * 60}+${tc.increment}`,
    Termination: state.outcome!.reason,
  }, state.clocks);
  return {
    id: `bot-${state.startedAt}`,
    createdAt: state.startedAt,
    source: friend ? 'friend' : 'bot',
    white,
    black,
    result,
    pgn,
    plies: state.moves.length,
    date,
    userColor: friend ? undefined : state.userColor,
    botId: friend ? undefined : bot?.id,
    botRating: friend || bot?.max ? undefined : botRating,
    timeControl: tc.id,
    reason: state.outcome!.reason,
  };
}

/** Uma partida contra o bot: estado, relógio, lances do motor, sons e gravação na biblioteca. */
export function useBotGame() {
  const { settings } = useSettings();
  const [state, dispatch] = useReducer(botGameReducer, undefined, () => restoreBotGame(Date.now()));
  const [engineStatus, setEngineStatus] = useState<EngineStatus>('loading');
  const [thinking, setThinking] = useState(false);

  const chess = useMemo(() => positionOf(state), [state.moves, state.config.startFen]); // eslint-disable-line react-hooks/exhaustive-deps
  const ply = state.moves.length;

  useEffect(() => {
    let alive = true;
    getEngine().ready.then(
      () => alive && setEngineStatus('ready'),
      () => alive && setEngineStatus('error'),
    );
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => persistBotGame(state), [state]);

  // Vez do bot: ele escolhe o lance como um humano do rating dele e gasta o tempo que um humano gastaria.
  const bot = findBot(state.config.bot);
  const botToMove = state.phase === 'playing' && !againstFriend(state) && sideToMove(state) !== state.userColor;
  const latest = useRef(state);
  latest.current = state;
  useEffect(() => {
    if (!botToMove || engineStatus !== 'ready' || !bot) return;
    const controller = new AbortController();
    const started = performance.now();
    const { clock, moves, config } = latest.current;
    const side = chess.turn() as Side;
    setThinking(true);
    (async () => {
      const botClock = clock ? { remaining: timeLeft(clock, side, Date.now()), increment: clock.increment } : null;
      const planned = config.opening && !config.startFen ? pickPlanned(config.opening, chess.fen()) : null;
      const prepared = planned ? chess.moves({ verbose: true }).find((item) => item.san === planned) : undefined;
      const result = prepared
        ? { uci: prepared.from + prepared.to + (prepared.promotion ?? ''), think: thinkTime('open', botClock, true, Math.random) }
        : await chooseBotMove({
            bot,
            chess,
            history: moves,
            fromStart: !config.startFen,
            clock: botClock,
            signal: controller.signal,
          });
      if (!result) return;
      await sleep(Math.max(0, result.think - (performance.now() - started)));
      if (controller.signal.aborted) return;
      setThinking(false);
      dispatch({ type: 'move', move: uciToMove(result.uci), ply, now: Date.now() });
    })().catch(() => setEngineStatus('error'));
    return () => {
      controller.abort();
      setThinking(false);
    };
  }, [botToMove, engineStatus, bot, chess, ply]);

  // Queda de seta.
  const { phase, clock } = state;
  useEffect(() => {
    if (phase !== 'playing' || !clock || clock.active === null) return;
    const active = clock.active;
    const id = window.setInterval(() => {
      if (timeLeft(clock, active, Date.now()) <= 0) dispatch({ type: 'flag', now: Date.now() });
    }, 100);
    return () => window.clearInterval(id);
  }, [phase, clock]);

  // Sons: um por lance, e um no fim da partida.
  const heard = useRef({ ply, phase });
  useEffect(() => {
    const before = heard.current;
    heard.current = { ply, phase };
    if (!settings.sound) return;
    if (phase === 'over' && before.phase === 'playing') {
      playSound('end');
    } else if (ply > before.ply) {
      const last = state.moves[ply - 1];
      playMove(last);
    }
  }, [ply, phase, settings.sound, state.moves]);

  // Partida terminada: acerta o rating e vai para a biblioteca. Cada partida passa por aqui uma vez só.
  const lang = settings.lang;
  const settled = useRef(0);
  useEffect(() => {
    if (state.phase !== 'over' || state.savedId || !state.outcome || state.moves.length === 0) return;
    if (settled.current === state.startedAt) return;
    settled.current = state.startedAt;
    (async () => {
      const rating = isRated(state, bot) && state.moves.length >= 2 ? await applyRating(state, bot!) : null;
      const botRating = rating?.botRating ?? (bot && !bot.max ? shownRating(bot.rating, calibrationFor(await loadCalibrations(), rhythmOf(state.config.timeControl))) : undefined);
      const names = { you: (await loadProfile()).name || translate(lang, 'play.you'), white: state.config.names?.w.trim() || translate(lang, 'side.w'), black: state.config.names?.b.trim() || translate(lang, 'side.b') };
      const game = toSavedGame(state, names, bot, botRating);
      await saveGame(game);
      void logActivity('games');
      if (!againstFriend(state) && state.moves.length >= 10) analysisQueue.enqueue([game.id]);
      dispatch({ type: 'saved', id: game.id, rating });
    })().catch(() => undefined);
  }, [state, lang, bot]);

  const configure = useCallback((config: GameConfig) => dispatch({ type: 'configure', config }), []);

  const start = useCallback(() => {
    const choice = state.config.color;
    const userColor: Side = choice === 'random' ? (Math.random() < 0.5 ? 'w' : 'b') : choice;
    dispatch({ type: 'start', userColor, now: Date.now() });
  }, [state.config.color]);

  const move = useCallback(
    (from: string, to: string, promotion?: string) =>
      dispatch({ type: 'move', move: { from, to, promotion }, ply, now: Date.now() }),
    [ply],
  );

  const undo = useCallback(() => dispatch({ type: 'undo' }), []);
  const peek = useCallback(() => dispatch({ type: 'peek' }), []);
  const resign = useCallback(() => dispatch({ type: 'resign', now: Date.now() }), []);
  const abort = useCallback(() => dispatch({ type: 'abort' }), []);
  const agreeDraw = useCallback(() => dispatch({ type: 'draw', ply, now: Date.now() }), [ply]);
  const fixBoard = useCallback((fixed: boolean) => dispatch({ type: 'fixBoard', fixed }), []);

  /** O melhor lance na posição atual, para a dica e para o bot julgar o pedido de empate. */
  const consult = useCallback(async () => {
    const result = await getEngine('play').search(chess.fen(), { depth: 12, multipv: 1 });
    return result?.lines[0] ?? null;
  }, [chess]);

  /** Propõe empate ao bot. Devolve false se ele recusar. */
  const offerDraw = useCallback(async () => {
    const line = ply < DRAW_PLIES ? null : await consult();
    if (!line || candidateWin(line) < DRAW_WIN) return false;
    dispatch({ type: 'draw', ply, now: Date.now() });
    return true;
  }, [consult, ply]);

  const backToSetup = useCallback(() => dispatch({ type: 'setup' }), []);

  return { state, chess, bot, engineStatus, thinking, configure, start, move, undo, peek, resign, abort, agreeDraw, offerDraw, consult, fixBoard, backToSetup };
}
