import { describe, expect, it } from 'vitest';
import { LEVELS, lineValue, pickMove, type ScoredMove } from './levels';


const lines: ScoredMove[] = [
  { move: 'e2e4', cp: 40 },
  { move: 'd2d4', cp: 30 },
  { move: 'g2g4', cp: -150 },
  { move: 'f2f3', cp: -900 },
];

describe('escolha de lance do bot', () => {
  it('com temperatura zero joga sempre o melhor', () => {
    expect(pickMove(lines, 0, () => 0.99)).toBe('e2e4');
    expect(pickMove([...lines].reverse(), 0, () => 0.99)).toBe('e2e4');
  });
  it('sem linhas devolve null', () => {
    expect(pickMove([], 100, () => 0.5)).toBeNull();
  });
  it('quanto maior a temperatura, mais lances ruins', () => {
    const blunderRate = (temperature: number) => {
      let seed = 1;
      const random = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
      let bad = 0;
      for (let i = 0; i < 4000; i++) {
        const move = pickMove(lines, temperature, random);
        if (move === 'g2g4' || move === 'f2f3') bad++;
      }
      return bad / 4000;
    };
    const low = blunderRate(30);
    const high = blunderRate(500);
    expect(low).toBeLessThan(0.02);
    expect(high).toBeGreaterThan(0.25);
  });
  it('mate vale mais que material, e mate mais rápido vale mais', () => {
    expect(lineValue({ move: 'a', mate: 1 })).toBeGreaterThan(lineValue({ move: 'b', mate: 3 }));
    expect(lineValue({ move: 'a', mate: 3 })).toBeGreaterThan(lineValue({ move: 'b', cp: 5000 }));
    expect(lineValue({ move: 'a', mate: -1 })).toBeLessThan(lineValue({ move: 'b', mate: -4 }));
    expect(lineValue({ move: 'a', mate: -4 })).toBeLessThan(lineValue({ move: 'b', cp: -5000 }));
  });
  it('os níveis ficam mais fortes em ordem', () => {
    for (let i = 1; i < LEVELS.length; i++) {
      expect(LEVELS[i].temperature).toBeLessThanOrEqual(LEVELS[i - 1].temperature);
    }
  });
});
