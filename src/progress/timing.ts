import { isError, type GameReview, type Phase } from '../analysis/review';
import { winFor, type PositionEval } from '../analysis/score';
import { categoryOf, type Side } from '../chess/clock';
import type { ParsedGame } from '../chess/pgn';
import type { SavedGame } from '../storage/games';
import type { Rhythm } from '../storage/profile';

// Gestão de tempo: onde o relógio foi gasto, o que acontece no apuro e quantas derrotas vieram da seta.
// Tudo sai do tempo anotado em cada lance (%clk). Partida sem essa anotação fica de fora, sem estimativa.

export interface TimeBase {
  /** segundos no começo da partida */
  base: number;
  increment: number;
  rhythm: Rhythm;
}

/** Lê o cabeçalho TimeControl do PGN ("180", "180+2"). Partidas por correspondência ("1/86400") e sem relógio não servem. */
export function parseTimeControl(text: string | undefined): TimeBase | null {
  const match = /^(\d+)(?:\+(\d+))?$/.exec(text?.trim() ?? '');
  if (!match) return null;
  const base = Number(match[1]);
  const increment = Number(match[2] ?? 0);
  if (base <= 0) return null;
  const rhythm = categoryOf({ id: '', minutes: base / 60, increment });
  return rhythm === 'none' ? null : { base, increment, rhythm };
}

export interface TimedMove {
  ply: number;
  /** segundos no relógio antes do lance */
  before: number;
  /** segundos gastos no lance */
  spent: number;
}

/** Quanto tempo um lado gastou em cada lance, ou null se falta a anotação de relógio em algum deles. */
export function timedMoves(parsed: ParsedGame, side: Side, time: TimeBase): TimedMove[] | null {
  const first = parsed.startFen.split(' ')[1] === 'b' ? 1 : 0;
  const out: TimedMove[] = [];
  let before = time.base;
  for (let i = 0; i < parsed.moves.length; i++) {
    if ((i + first) % 2 !== (side === 'w' ? 0 : 1)) continue;
    const { clock } = parsed.moves[i];
    if (clock === undefined) return null;
    out.push({ ply: i + 1, before, spent: Math.max(0, before + time.increment - clock) });
    before = clock;
  }
  return out.length > 0 ? out : null;
}

/** Abaixo disto é apuro: 10% do tempo inicial, nunca menos de 10 segundos nem mais de um minuto. */
export const troubleLimit = (time: TimeBase): number => Math.max(10, Math.min(60, time.base * 0.1));

/** Lance demorado: levou pelo menos 10% do tempo inicial (e 5 segundos). */
export const longLimit = (time: TimeBase): number => Math.max(5, time.base * 0.1);

/** A pessoa perdeu porque o tempo acabou? Null quando não dá para saber como a partida terminou. */
export function lostOnTime(game: Pick<SavedGame, 'reason' | 'pgn' | 'result' | 'userColor'>): boolean | null {
  const lost = game.result === (game.userColor === 'w' ? '0-1' : '1-0');
  if (!lost) return false;
  if (game.reason) return game.reason === 'time';
  const termination = /\[Termination "([^"]*)"\]/.exec(game.pgn)?.[1];
  if (!termination) return null;
  // Chess.com: "Fulano won on time". Lichess: "Time forfeit". Partida do próprio app reimportada: "time".
  return /won on time|time forfeit|^time$/i.test(termination);
}

export interface ErrorRate {
  moves: number;
  errors: number;
}

export interface TimingStats {
  /** partidas analisadas com o tempo de cada lance */
  games: number;
  /** segundos gastos e lances por fase */
  phases: Record<Phase, { seconds: number; moves: number }>;
  /** lances demorados, e quantos deles foram erro ou capivarada */
  long: ErrorRate;
  calm: ErrorRate;
  trouble: ErrorRate;
  /** partidas em que a pessoa chegou a ficar no apuro */
  troubleGames: number;
  /** derrotas em que se sabe como a partida acabou, e quantas foram no tempo */
  losses: number;
  timeLosses: number;
  /** derrotas no tempo analisadas, e em quantas a posição final não era pior para a pessoa */
  timeLossesReviewed: number;
  timeLossesFine: number;
}

export const emptyTiming = (): TimingStats => ({
  games: 0,
  phases: { open: { seconds: 0, moves: 0 }, mid: { seconds: 0, moves: 0 }, end: { seconds: 0, moves: 0 } },
  long: { moves: 0, errors: 0 },
  calm: { moves: 0, errors: 0 },
  trouble: { moves: 0, errors: 0 },
  troubleGames: 0,
  losses: 0,
  timeLosses: 0,
  timeLossesReviewed: 0,
  timeLossesFine: 0,
});

/** Conta o resultado de uma partida com relógio. Não depende de análise nem do tempo por lance. */
export function addResult(stats: TimingStats, game: SavedGame, last?: PositionEval): void {
  if (game.result !== (game.userColor === 'w' ? '0-1' : '1-0')) return;
  const onTime = lostOnTime(game);
  if (onTime === null) return;
  stats.losses += 1;
  if (!onTime) return;
  stats.timeLosses += 1;
  if (!last) return;
  stats.timeLossesReviewed += 1;
  if (winFor(last.cp, game.userColor!) >= 45) stats.timeLossesFine += 1;
}

/** Soma os lances de uma partida analisada. Sem o tempo por lance, não conta nada. */
export function addMoves(stats: TimingStats, parsed: ParsedGame, review: GameReview, side: Side, time: TimeBase): void {
  const timed = timedMoves(parsed, side, time);
  if (!timed) return;
  stats.games += 1;
  const count = (rate: ErrorRate, error: boolean) => {
    rate.moves += 1;
    if (error) rate.errors += 1;
  };
  let trouble = false;
  for (const { ply, before, spent } of timed) {
    const move = review.moves[ply - 1];
    if (!move) break;
    const error = isError(move.class);
    stats.phases[move.phase].seconds += spent;
    stats.phases[move.phase].moves += 1;
    if (spent >= longLimit(time)) count(stats.long, error);
    if (before < troubleLimit(time)) {
      trouble = true;
      count(stats.trouble, error);
    } else count(stats.calm, error);
  }
  if (trouble) stats.troubleGames += 1;
}

/** Soma as contas de uma partida às do ritmo dela. */
export function mergeTiming(into: TimingStats, from: TimingStats): void {
  for (const key of ['games', 'troubleGames', 'losses', 'timeLosses', 'timeLossesReviewed', 'timeLossesFine'] as const) into[key] += from[key];
  for (const phase of ['open', 'mid', 'end'] as const) {
    into.phases[phase].seconds += from.phases[phase].seconds;
    into.phases[phase].moves += from.phases[phase].moves;
  }
  for (const key of ['long', 'calm', 'trouble'] as const) {
    into[key].moves += from[key].moves;
    into[key].errors += from[key].errors;
  }
}

export type Timing = Partial<Record<Rhythm, TimingStats>>;

/** O ritmo com mais dados: é o que a tela mostra primeiro. */
export const mainRhythm = (timing: Timing): Rhythm | undefined =>
  (Object.keys(timing) as Rhythm[]).sort((a, b) => timing[b]!.games - timing[a]!.games || timing[b]!.losses - timing[a]!.losses)[0];

export const rateOf = ({ moves, errors }: ErrorRate): number | null => (moves > 0 ? errors / moves : null);

/** Abaixo disto a comparação entre calma e apuro diz pouco. */
export const MIN_TROUBLE_MOVES = 20;

export const hasTimeProblem = (stats: TimingStats): boolean => stats.losses >= 8 && stats.timeLosses / stats.losses >= 0.3;
