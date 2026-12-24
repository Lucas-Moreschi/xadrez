import { describe, expect, it } from 'vitest';
import { nextRating } from '../train/rating';
import { chesscomToLichess, chooseMove, lichessToChesscom, paramsFor, skillFor, type Candidate, type FitRow } from './brain';
import fit from './fit.json';
import { BOTS, findBot, suggestBot } from './ladder';
import scale from './scale.json';

const seeded = (seed: number) => () => {
  seed = (seed * 1664525 + 1013904223) % 4294967296;
  return seed / 4294967296;
};

describe('cérebro dos bots', () => {
  const lines = [
    { move: 'e2e4', cp: 40 },
    { move: 'a2a3', cp: 0 },
    { move: 'g2g4', cp: -300 },
  ] as Candidate[];
  const share = (temp: number, move: string) => {
    const random = seeded(7);
    let hits = 0;
    for (let i = 0; i < 2000; i++) if (chooseMove(lines, temp, random) === move) hits += 1;
    return hits / 2000;
  };

  it('erra menos quando a folga é menor', () => {
    expect(share(0.5, 'e2e4')).toBeGreaterThan(share(5, 'e2e4'));
    expect(share(0.5, 'g2g4')).toBeLessThan(0.001);
    expect(share(12, 'g2g4')).toBeGreaterThan(share(3, 'g2g4'));
  });

  it('a conversão entre Chess.com e Lichess vai e volta', () => {
    for (const rating of [300, 500, 1100, 1900, 2400]) expect(lichessToChesscom(chesscomToLichess(rating))).toBeCloseTo(rating, 0);
  });

  it('a escala medida é crescente e a escada inteira fica mais forte a cada degrau', () => {
    const points = scale.scale;
    for (let i = 1; i < points.length; i++) expect(points[i].elo).toBeGreaterThan(points[i - 1].elo);
    const params = BOTS.filter((bot) => !bot.max).map((bot) => paramsFor(skillFor(chesscomToLichess(bot.rating), points), fit.rows as FitRow[]));
    for (let i = 1; i < params.length; i++) {
      expect(params[i].temp.mid).toBeLessThan(params[i - 1].temp.mid + 0.3);
      expect(params[i].depth).toBeGreaterThanOrEqual(params[i - 1].depth);
      expect(params[i].temp.mid).toBeGreaterThan(0);
    }
  });

  it('indica o bot mais próximo e acha pelo nome interno', () => {
    expect(suggestBot(500).rating).toBe(550);
    expect(findBot('max')?.max).toBe(true);
    expect(findBot(undefined)).toBeUndefined();
  });
});

describe('rating', () => {
  it('ganhar de alguém igual sobe, perder desce o mesmo tanto', () => {
    const up = nextRating({ r: 1000, n: 50 }, 1000, 1);
    const down = nextRating({ r: 1000, n: 50 }, 1000, 0);
    expect(up.delta).toBe(12);
    expect(down.delta).toBe(-12);
    expect(up.rating.n).toBe(51);
  });
});
