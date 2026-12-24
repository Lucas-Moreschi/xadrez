import { describe, expect, it } from 'vitest';
import { nextRecord, solvedCount, strongThemes, themeStats, weakThemes, type PuzzleRecord } from './history';
import { expectedScore } from './rating';

const DAY = 24 * 60 * 60 * 1000;
const puzzle = { rating: 1000, themes: ['fork'] };

describe('fila de revisão dos problemas errados', () => {
  it('refazer minutos depois não empurra a revisão', () => {
    const missed = nextRecord(undefined, puzzle, false, 0, 1000);
    const soon = nextRecord(missed, puzzle, true, 60_000);
    expect(soon.due).toBe(missed.due);
    expect(soon.stage).toBe(0);
  });
  it('sai da fila com três acertos em dias diferentes', () => {
    let record = nextRecord(undefined, puzzle, false, 0, 1000);
    for (let i = 0; i < 3; i++) {
      expect(record.due).toBeDefined();
      record = nextRecord(record, puzzle, true, record.due! + 1);
    }
    expect(record.due).toBeUndefined();
  });
  it('acerto novo não entra na fila, e o primeiro resultado fica guardado', () => {
    expect(nextRecord(undefined, puzzle, true, 0, 900)).toMatchObject({ first: true, mine: 900, fails: 0 });
    expect(nextRecord(nextRecord(undefined, puzzle, false, 0), puzzle, true, DAY).first).toBe(false);
  });
});

/** Um jogador com a mesma força em todos os temas, a não ser em `weak`. */
function player(count: number, strength: number, random: () => number, weak?: string): Map<string, PuzzleRecord> {
  const themes = Array.from({ length: 25 }, (_, i) => `t${i}`);
  const records = new Map<string, PuzzleRecord>();
  for (let i = 0; i < count; i++) {
    const mine = strength + (random() - 0.5) * 120;
    const rating = strength + (random() - 0.5) * 240;
    const own = [themes[Math.floor(random() ** 2 * 25)], themes[Math.floor(random() * 25)]];
    const real = weak && own.includes(weak) ? strength - 500 : strength;
    records.set(String(i), nextRecord(undefined, { rating, themes: [...new Set(own)] }, random() < expectedScore(real, rating), 0, mine));
  }
  return records;
}

/** Sorteio com semente, para o teste dar sempre o mesmo resultado. */
const seeded = (seed: number) => () => ((seed = (seed * 48271) % 2147483647) / 2147483647);

describe('tema fraco', () => {
  it('quase nunca aparece para quem joga igual em todos os temas', () => {
    for (const count of [60, 100, 300]) {
      const random = seeded(count);
      const flagged = Array.from({ length: 300 }, () => weakThemes(themeStats(player(count, 1000, random))).length > 0).filter(Boolean).length;
      expect(flagged / 300, `${count} problemas`).toBeLessThan(0.05);
    }
  });
  it('aparece para quem vai muito pior num tema', () => {
    const random = seeded(7);
    const found = Array.from({ length: 100 }, () => weakThemes(themeStats(player(400, 1200, random, 't0')))[0]?.theme).filter((theme) => theme === 't0').length;
    expect(found).toBeGreaterThan(80);
  });
  it('não conclui com pouca amostra nem com registro antigo ou de corrida', () => {
    const misses = (n: number, mine?: number) => new Map(Array.from({ length: n }, (_, i) => [String(i), nextRecord(undefined, puzzle, false, 0, mine)] as const));
    expect(weakThemes(themeStats(misses(14, 1000)))).toEqual([]);
    expect(themeStats(misses(36))).toEqual([]);
    expect(strongThemes(themeStats(misses(14, 1000)))).toEqual([]);
  });
});

it('problema resolvido é o que foi acertado, não o tentado', () => {
  const records = new Map([1, 2, 3].map((n) => [String(n), nextRecord(undefined, puzzle, n === 1, 0)] as const));
  expect(solvedCount(records)).toBe(1);
});
