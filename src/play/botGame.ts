import {
  createClock,
  findTimeControl,
  press,
  resumeClock,
  stopClock,
  timeLeft,
  type ClockState,
  type Side,
} from '../chess/clock';
import type { OpeningPlan } from './openingPlan';
import { draw, other, outcomeOf, outcomeOnTime, replay, win, type MoveInput, type Outcome } from '../chess/game';

export interface GameConfig {
  color: Side | 'random';
  /** nível antigo; hoje só identifica partidas antigas */
  level: number;
  /** id de um TimeControl */
  timeControl: string;
  /** id do bot adversário (src/bots/ladder.ts) */
  bot?: string;
  /** "friend": duas pessoas no mesmo aparelho, sem bot */
  opponent?: 'bot' | 'friend';
  /** posição inicial diferente da padrão (a partida não vale rating) */
  startFen?: string;
  /** abertura que o bot segue enquanto a partida estiver nela (a partida não vale rating) */
  opening?: OpeningPlan;
  /** xadrez às cegas: as peças ficam invisíveis para a pessoa (a partida não vale rating) */
  blindfold?: boolean;
  /** jogar com ajuda: dica de lance e aviso de peça em perigo (a partida não vale rating) */
  assisted?: boolean;
  /** primeira partida guiada: orientações curtas durante a partida (sem relógio e sem rating) */
  guided?: boolean;
  /** contra amigo: o tabuleiro fica parado em vez de virar para quem está na vez */
  fixedBoard?: boolean;
  /** contra amigo: nomes de quem joga de brancas e de pretas */
  names?: Record<Side, string>;
}

/** Como a partida mexeu no rating do jogador contra bots. */
export interface RatingChange {
  /** "none": pontuação própria das partidas sem relógio */
  rhythm: 'none' | 'bullet' | 'blitz' | 'rapid' | 'classical';
  before: number;
  after: number;
  botRating: number;
}

export const DEFAULT_CONFIG: GameConfig = { color: 'w', level: 3, timeControl: 'none' };

export type Phase = 'setup' | 'playing' | 'over';

/** Tudo o que define uma partida contra o bot. É JSON puro, para poder ser salvo e restaurado. */
export interface BotGameState {
  phase: Phase;
  config: GameConfig;
  userColor: Side;
  /** lances em SAN (inglês), do primeiro ao último */
  moves: string[];
  clock: ClockState | null;
  /** tempo que sobrou para quem jogou depois de cada lance, em ms (partidas com relógio; ausente nas antigas) */
  clocks?: number[];
  outcome: Outcome | null;
  startedAt: number;
  /** id na biblioteca de partidas, depois de salva */
  savedId: string | null;
  /** o jogador voltou lance: a partida deixa de valer rating */
  undone?: boolean;
  /** às cegas: quantas vezes a pessoa espiou as peças */
  peeks?: number;
  rating?: RatingChange | null;
  /** partida guiada: orientações que a pessoa já fechou ("all": todas) */
  closedTips?: string[];
}

export type BotGameAction =
  | { type: 'configure'; config: GameConfig }
  | { type: 'start'; userColor: Side; now: number; config?: GameConfig }
  /** `ply` é quantos lances já tinham sido jogados quando o lance foi escolhido; se mudou, o lance é descartado */
  | { type: 'move'; move: MoveInput; ply: number; now: number }
  | { type: 'undo' }
  | { type: 'peek' }
  | { type: 'resign'; now: number }
  /** cancela uma partida que mal começou: não guarda nem mexe no rating */
  | { type: 'abort' }
  /** empate aceito pelos dois; `ply` descarta a resposta que chegou depois de outro lance */
  | { type: 'draw'; ply: number; now: number }
  | { type: 'fixBoard'; fixed: boolean }
  | { type: 'flag'; now: number }
  | { type: 'setup' }
  /** o app ficou parado (celular bloqueado) na vez do bot: esse tempo não é dele */
  | { type: 'pause'; ms: number }
  | { type: 'closeTip'; id: string }
  /** troca tudo pelo que está guardado: esta aba passou a mostrar a partida de outra */
  | { type: 'load'; state: BotGameState }
  | { type: 'saved'; id: string; rating?: RatingChange | null };

export function initialState(config: GameConfig = DEFAULT_CONFIG): BotGameState {
  return {
    phase: 'setup',
    config,
    userColor: config.color === 'b' ? 'b' : 'w',
    moves: [],
    clock: null,
    outcome: null,
    startedAt: 0,
    savedId: null,
  };
}

const firstToMove = (state: BotGameState): Side => (state.config.startFen?.split(' ')[1] === 'b' ? 'b' : 'w');

export const sideToMove = (state: BotGameState): Side => (state.moves.length % 2 === 0 ? firstToMove(state) : other(firstToMove(state)));

export const againstFriend = (state: BotGameState): boolean => state.config.opponent === 'friend';

/** Às cegas só existe contra bot. */
export const isBlindfold = (state: Pick<BotGameState, 'config'>): boolean => state.config.opponent !== 'friend' && Boolean(state.config.blindfold);

export const isUserTurn = (state: BotGameState): boolean =>
  state.phase === 'playing' && (againstFriend(state) || sideToMove(state) === state.userColor);

export const positionOf = (state: BotGameState) => replay(state.moves, state.config.startFen);

/** Até o segundo lance de cada lado ainda dá para cancelar sem perder nada. */
export const ABORT_PLIES = 4;
export const canAbort = (state: BotGameState): boolean => state.phase === 'playing' && state.moves.length < ABORT_PLIES;

/** Quantos lances o "voltar lance" desfaz agora (0 = não dá para voltar). Só existe em partida sem relógio. */
export function undoPlies(state: BotGameState): number {
  if (state.phase !== 'playing' || state.clock !== null) return 0;
  // Na vez do usuário desfaz a resposta do bot e o lance dele; na vez do bot (ou contra amigo), só o último lance.
  const plies = !againstFriend(state) && sideToMove(state) === state.userColor ? 2 : 1;
  return state.moves.length >= plies ? plies : 0;
}

/** O relógio começa correndo para quem joga primeiro (as pretas, se a posição inicial for delas). */
function startClock(state: BotGameState, now: number): ClockState | null {
  const clock = createClock(findTimeControl(state.config.timeControl), now);
  return clock && firstToMove(state) === 'b' ? { ...clock, active: 'b' } : clock;
}

/** O relógio está correndo para uma pessoa? Para ela o tempo não para, nem com o app fechado. */
const personOnClock = (state: BotGameState): boolean => againstFriend(state) || state.clock?.active === state.userColor;

function finish(state: BotGameState, outcome: Outcome, now: number): BotGameState {
  return { ...state, phase: 'over', outcome, clock: state.clock ? stopClock(state.clock, now) : null };
}

export function botGameReducer(state: BotGameState, action: BotGameAction): BotGameState {
  switch (action.type) {
    case 'configure':
      return state.phase === 'setup' ? { ...state, config: action.config } : state;

    case 'start': {
      const config = action.config ?? state.config;
      return {
        ...state,
        config,
        phase: 'playing',
        userColor: action.userColor,
        moves: [],
        clock: startClock({ ...state, config, moves: [] }, action.now),
        clocks: [],
        outcome: null,
        startedAt: action.now,
        savedId: null,
        undone: false,
        peeks: 0,
        rating: null,
        closedTips: [],
      };
    }

    case 'move': {
      if (state.phase !== 'playing' || action.ply !== state.moves.length) return state;
      const mover = sideToMove(state);
      const chess = positionOf(state);
      // A seta caiu antes de o lance chegar: vale a queda de seta.
      if (state.clock && timeLeft(state.clock, mover, action.now) <= 0) {
        return finish(state, outcomeOnTime(chess, mover), action.now);
      }
      let san: string;
      try {
        san = chess.move(action.move).san;
      } catch {
        return state;
      }
      const clock = state.clock ? press(state.clock, action.now) : null;
      const next: BotGameState = {
        ...state,
        moves: [...state.moves, san],
        clock,
        clocks: clock ? [...(state.clocks ?? []), clock.remaining[mover]] : undefined,
      };
      const outcome = outcomeOf(chess);
      return outcome ? finish(next, outcome, action.now) : next;
    }

    case 'undo': {
      const plies = undoPlies(state);
      return plies === 0 ? state : { ...state, moves: state.moves.slice(0, -plies), undone: true };
    }

    case 'peek':
      return state.phase === 'playing' ? { ...state, peeks: (state.peeks ?? 0) + 1 } : state;

    case 'resign':
      // Contra amigo, quem desiste é quem está na vez.
      return state.phase === 'playing' ? finish(state, win(other(againstFriend(state) ? sideToMove(state) : state.userColor), 'resign'), action.now) : state;

    case 'abort':
      return canAbort(state) ? { ...initialState({ ...state.config, guided: undefined }), userColor: state.userColor } : state;

    case 'draw':
      return state.phase === 'playing' && action.ply === state.moves.length ? finish(state, draw('agreement'), action.now) : state;

    case 'fixBoard':
      return { ...state, config: { ...state.config, fixedBoard: action.fixed || undefined } };

    case 'flag': {
      if (state.phase !== 'playing' || !state.clock || state.clock.active === null) return state;
      const flagged = state.clock.active;
      if (timeLeft(state.clock, flagged, action.now) > 0) return state;
      return finish(state, outcomeOnTime(positionOf(state), flagged), action.now);
    }

    case 'setup':
      return { ...initialState({ ...state.config, guided: undefined }), userColor: state.userColor };

    case 'pause':
      return state.phase === 'playing' && state.clock?.since && !personOnClock(state) ? { ...state, clock: { ...state.clock, since: state.clock.since + action.ms } } : state;

    case 'closeTip':
      return { ...state, closedTips: [...(state.closedTips ?? []), action.id] };

    case 'load':
      return action.state;

    case 'saved':
      return state.phase === 'over' ? { ...state, savedId: action.id, rating: action.rating ?? null } : state;
  }
}

export const STORAGE_KEY = 'xadrez.partida-atual';

export function persistBotGame(state: BotGameState, now = Date.now()) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...state, savedAt: now }));
  } catch {
    // Sem espaço ou em modo privado: a partida só não sobrevive a um recarregamento.
  }
}

/**
 * Restaura a partida em andamento ao reabrir o app. Na vez da pessoa o relógio continuou correndo, como numa partida
 * de verdade: recarregar não devolve tempo. Na vez do bot ele recomeça o lance, porque com o app fechado ele não pensa.
 */
export function restoreBotGame(now: number): BotGameState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const { savedAt, ...state } = JSON.parse(raw) as BotGameState & { savedAt?: number };
      replay(state.moves, state.config.startFen); // lança erro se os lances salvos não fizerem sentido
      if (!state.clock) return state;
      // Sem `savedAt` é uma partida de antes desta regra: retoma do jeito antigo, sem descontar nada.
      return savedAt && personOnClock(state) ? state : { ...state, clock: resumeClock(state.clock, now) };
    }
  } catch {
    // dado corrompido: começa do zero
  }
  return initialState();
}
