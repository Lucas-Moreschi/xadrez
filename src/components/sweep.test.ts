import { describe, expect, it } from 'vitest';
import { squareAt, squaresAlong } from './sweep';

describe('marcar arrastando', () => {
  it('acha a casa dos dois lados do tabuleiro', () => {
    expect(squareAt(0.5, 7.5, 'w')).toBe('a1');
    expect(squareAt(0.5, 7.5, 'b')).toBe('h8');
    expect(squareAt(-0.1, 3, 'w')).toBeNull();
    expect(squareAt(8, 3, 'w')).toBeNull();
  });

  it('não pula casa num gesto rápido', () => {
    expect(squaresAlong([2.5, 7.5], [2.5, 0.5], 'w')).toEqual(['c1', 'c2', 'c3', 'c4', 'c5', 'c6', 'c7', 'c8']);
  });

  it('numa diagonal torta só marca a diagonal', () => {
    const diagonal = ['a1', 'b2', 'c3', 'd4', 'e5', 'f6', 'g7', 'h8'];
    expect(squaresAlong([0.5, 7.5], [7.5, 0.5], 'w')).toEqual(diagonal);
    expect(squaresAlong([0.3, 7.4], [7.6, 0.8], 'w')).toEqual(diagonal);
    // tremida, um terço de casa para cada lado
    const path: [number, number][] = Array.from({ length: 15 }, (_, i) => [0.5 + i / 2 + (i % 2 ? 0.17 : -0.17), 7.5 - i / 2 + (i % 2 ? 0.17 : -0.17)]);
    const seen = path.slice(1).flatMap((point, i) => squaresAlong(path[i], point, 'w'));
    expect([...new Set(seen)]).toEqual(diagonal);
  });

  it('uma linha reta vale mesmo pela beirada das casas', () => {
    expect(squaresAlong([0.5, 4.97], [7.5, 4.97], 'w')).toEqual(['a4', 'b4', 'c4', 'd4', 'e4', 'f4', 'g4', 'h4']);
  });
});
