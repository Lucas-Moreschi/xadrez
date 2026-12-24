import type { EngineLine, SearchOptions } from './uci';

/**
 * Níveis antigos. Ainda não têm rating: os bots calibrados contra
 * partidas humanas reais ficam em src/bots.
 *
 * O enfraquecimento funciona assim: o motor devolve várias linhas com a avaliação de cada uma
 * e o bot sorteia entre elas. Quanto maior a "temperatura", mais chance de escolher um lance pior.
 */
export interface Level {
  id: number;
  search: SearchOptions;
  /** em centésimos de peão; 0 = sempre o melhor lance */
  temperature: number;
}

export const LEVELS: Level[] = [
  { id: 1, search: { depth: 1, multipv: 50 }, temperature: 500 },
  { id: 2, search: { depth: 2, multipv: 30 }, temperature: 300 },
  { id: 3, search: { depth: 3, multipv: 16 }, temperature: 180 },
  { id: 4, search: { depth: 4, multipv: 10 }, temperature: 110 },
  { id: 5, search: { depth: 5, multipv: 6 }, temperature: 60 },
  { id: 6, search: { depth: 7, multipv: 4 }, temperature: 30 },
  { id: 7, search: { depth: 10, multipv: 1 }, temperature: 0 },
  { id: 8, search: { movetime: 1500, multipv: 1 }, temperature: 0 },
];

export function findLevel(id: number): Level {
  return LEVELS.find((level) => level.id === id) ?? LEVELS[2];
}

/** Um lance com a avaliação que o motor deu a ele. */
export type ScoredMove = Pick<EngineLine, 'move' | 'cp' | 'mate'>;

const CP_CAP = 1500;
const MATE_VALUE = 2000;

/** Avaliação numa escala única: mate vale mais que qualquer vantagem material. */
export function lineValue(line: ScoredMove): number {
  if (line.mate !== undefined) {
    return line.mate > 0 ? MATE_VALUE - line.mate : -MATE_VALUE - line.mate;
  }
  return Math.max(-CP_CAP, Math.min(CP_CAP, line.cp ?? 0));
}

/**
 * Sorteia um lance entre as linhas do motor, com peso exp(avaliação / temperatura).
 * `random` devolve um número em [0, 1), como Math.random.
 */
export function pickMove(lines: readonly ScoredMove[], temperature: number, random: () => number): string | null {
  if (lines.length === 0) return null;
  const values = lines.map(lineValue);
  const best = Math.max(...values);
  if (temperature <= 0) return lines[values.indexOf(best)].move;

  const weights = values.map((value) => Math.exp((value - best) / temperature));
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  let roll = random() * total;
  for (let i = 0; i < lines.length; i++) {
    roll -= weights[i];
    if (roll < 0) return lines[i].move;
  }
  return lines[lines.length - 1].move;
}
