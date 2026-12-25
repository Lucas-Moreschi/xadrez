import type { Side } from '../chess/clock';

const FILES = 'abcdefgh';

/** A casa debaixo de um ponto do tabuleiro, medido em casas a partir do canto de cima à esquerda. Fora dele, null. */
export function squareAt(x: number, y: number, orientation: Side): string | null {
  const column = Math.floor(x);
  const row = Math.floor(y);
  if (column < 0 || column > 7 || row < 0 || row > 7) return null;
  return orientation === 'w' ? `${FILES[column]}${8 - row}` : `${FILES[7 - column]}${row + 1}`;
}

/**
 * Quanto da casa conta ao arrastar: um losango, sem os cantos. Numa diagonal feita à mão o ponteiro sempre raspa o canto
 * das vizinhas, e elas não podem marcar. Acima de 0,5, para uma linha reta pela beirada das casas continuar valendo.
 */
const REACH = 0.55;
const offCorner = ([x, y]: readonly [number, number]) => Math.abs(x - Math.floor(x) - 0.5) + Math.abs(y - Math.floor(y) - 0.5) <= REACH;

/** As casas entre dois pontos do arraste: num gesto rápido o navegador só avisa de vez em quando, e as do meio ficariam para trás. */
export function squaresAlong(from: readonly [number, number], to: readonly [number, number], orientation: Side): string[] {
  const steps = Math.max(1, Math.ceil(Math.hypot(to[0] - from[0], to[1] - from[1]) * 25));
  const found: string[] = [];
  for (let i = 1; i <= steps; i++) {
    const point = [from[0] + ((to[0] - from[0]) * i) / steps, from[1] + ((to[1] - from[1]) * i) / steps] as const;
    const square = offCorner(point) ? squareAt(...point, orientation) : null;
    if (square && square !== found.at(-1)) found.push(square);
  }
  return found;
}
