import { describe, expect, it } from 'vitest';
import { nextRating } from '../train/rating';
import { Chess } from 'chess.js';
import { chesscomToLichess, chooseMove, decide, eloFor, lichessToChesscom, paramsFor, seesMate, skillFor, techniqueIn, type Candidate, type FitRow } from './brain';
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

describe('bot com a partida ganha', () => {
  const pick = (lines: Candidate[], temp = 6) => {
    const random = seeded(3);
    const count: Record<string, number> = {};
    for (let i = 0; i < 1000; i++) {
      const move = chooseMove(lines, temp, random)!;
      count[move] = (count[move] ?? 0) + 1;
    }
    return count;
  };

  it('ainda prefere ganhar mais material e dar o mate mais curto', () => {
    const count = pick([{ move: 'a1a8', mate: 1 }, { move: 'a1a7', mate: 5 }, { move: 'a1a2', cp: 900 }]);
    expect(count.a1a8).toBeGreaterThan(900);
    expect(pick([{ move: 'd1d8', cp: 1500 }, { move: 'd1d2', cp: 900 }]).d1d8).toBeGreaterThan(900);
  });

  it('não vira torre, bispo ou cavalo à toa, mas vira quando é preciso', () => {
    expect(pick([{ move: 'c7c8q', cp: 900 }, { move: 'c7c8r', cp: 890 }, { move: 'c7c8n', cp: 880 }], 12)).toEqual({ c7c8q: 1000 });
    expect(pick([{ move: 'c7c8q', cp: 0 }, { move: 'c7c8r', mate: 6 }]).c7c8r).toBeGreaterThan(990);
  });

  it('a técnica de final cresce com o rating, e só vale contra o rei sozinho', () => {
    const queen = '8/8/8/3k4/8/8/8/3QK3 w - - 0 1';
    const rook = '8/8/8/3k4/8/8/8/3RK3 w - - 0 1';
    expect(techniqueIn(queen, 250)).toBeLessThan(0.2);
    expect(techniqueIn(queen, 1000)).toBeGreaterThan(0.8);
    expect(techniqueIn(rook, 1000)).toBeLessThan(0.5);
    expect(techniqueIn(rook, 1300)).toBeGreaterThan(0.8);
    expect(techniqueIn(queen.replace(' w ', ' b '), 1000)).toBeNull();
    expect(techniqueIn('8/p7/8/3k4/8/8/8/3QK3 w - - 0 1', 1000)).toBeNull();
    expect(techniqueIn(new Chess().fen(), 1000)).toBeNull();
  });

  it('quem está ganhando não fica repetindo a posição', async () => {
    const chess = new Chess('4k3/pp6/8/8/8/8/PP6/3QK3 w - - 0 1');
    const legal = chess.moves({ verbose: true }).map((move) => ({ uci: move.from + move.to, after: move.after }));
    const back = legal.find(({ uci }) => uci === 'd1d2')!;
    const random = seeded(5);
    let repeated = 0;
    for (let i = 0; i < 200; i++) {
      const params = { depth: 3, temp: { open: 3, mid: 3, end: 3 } };
      const choice = await decide({ fen: chess.fen(), rating: 1200, params, legal, history: [back.after, back.after], random }, async () => [{ move: 'd1d2', cp: 900 }, { move: 'd1d3', cp: 900 }]);
      if (choice?.uci === 'd1d2') repeated += 1;
    }
    expect(repeated).toBeLessThan(5);
  });

  it('o mais fraco deixa passar mate em 1 às vezes; o forte, quase nunca', async () => {
    const chess = new Chess('6k1/5ppp/8/8/8/8/3Q1PPP/4R1K1 w - - 0 1');
    const legal = chess.moves({ verbose: true }).map((move) => ({ uci: move.from + move.to, after: move.after }));
    const found = async (rating: number) => {
      const random = seeded(11);
      let hits = 0;
      for (let i = 0; i < 400; i++) {
        const params = { depth: 3, temp: { open: 6, mid: 6, end: 6 } };
        const choice = await decide({ fen: chess.fen(), rating, params, legal, history: [], random }, async () => [{ move: 'e1e8', mate: 1 }, { move: 'h2h3', cp: 1000 }]);
        if (choice?.uci === 'e1e8') hits += 1;
      }
      return hits / 400;
    };
    expect(await found(250)).toBeCloseTo(seesMate(250), 1);
    expect(await found(1000)).toBeGreaterThan(0.75);
    expect(await found(2000)).toBeGreaterThan(0.98);
  });

  it('o ajuste e a força vão e voltam pela escala', () => {
    for (const skill of [700, 1250, 2650]) expect(skillFor(eloFor(skill, scale.scale), scale.scale)).toBeCloseTo(skill, 0);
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
