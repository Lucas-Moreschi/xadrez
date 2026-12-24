import type { Rating } from '../storage/profile';

/** Chance de acerto esperada (fórmula do Elo) de um jogador contra um problema. */
export const expectedScore = (player: number, opponent: number) => 1 / (1 + 10 ** ((opponent - player) / 400));

/** O rating anda mais rápido no começo, enquanto ainda não sabemos o nível do jogador. */
export const kFactor = (n: number) => (n < 10 ? 64 : n < 30 ? 40 : 24);

export const MIN_RATING = 100;
export const MAX_RATING = 3200;

/** Novo rating depois de um resultado (1 vitória, 0.5 empate, 0 derrota) contra um adversário de rating fixo. */
export function nextRating(current: Rating, opponent: number, score: number): { rating: Rating; delta: number } {
  const change = kFactor(current.n) * (score - expectedScore(current.r, opponent));
  const r = Math.max(MIN_RATING, Math.min(MAX_RATING, Math.round(current.r + change)));
  return { rating: { r, n: current.n + 1 }, delta: r - current.r };
}
