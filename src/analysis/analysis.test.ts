import { Chess } from 'chess.js';
import { describe, expect, it } from 'vitest';
import { allOpenings, bookPlies, identifyOpening } from '../chess/openings';
import { parsePgn } from '../chess/pgn';
import { classifyLoss, phaseOf, reviewGame, type GameAnalysis } from './review';
import { formatEval, lineToEval, moveAccuracy, winPercent } from './score';

describe('avaliação', () => {
  it('converte do ponto de vista de quem joga para o das brancas', () => {
    expect(lineToEval({ move: 'e2e4', cp: 30, depth: 1, pv: [] }, 'w').cp).toBe(30);
    expect(lineToEval({ move: 'e7e5', cp: 30, depth: 1, pv: [] }, 'b').cp).toBe(-30);
    const mate = lineToEval({ move: 'a1a8', mate: 2, depth: 1, pv: [] }, 'b');
    expect(mate.mate).toBe(-2);
    expect(mate.cp).toBeLessThan(-9000);
  });

  it('chance de vitória: 50% no empate, simétrica, e mate vale tudo', () => {
    expect(winPercent(0)).toBe(50);
    expect(winPercent(100) + winPercent(-100)).toBeCloseTo(100);
    expect(winPercent(100)).toBeGreaterThan(55);
    expect(winPercent(100)).toBeLessThan(62);
    expect(winPercent(9990)).toBe(100);
    expect(winPercent(-9990)).toBe(0);
  });

  it('precisão cai com a perda', () => {
    expect(moveAccuracy(0)).toBeCloseTo(100, 0);
    expect(moveAccuracy(10)).toBeGreaterThan(moveAccuracy(20));
    expect(moveAccuracy(100)).toBeGreaterThanOrEqual(0);
  });

  it('formata a avaliação', () => {
    expect(formatEval({ cp: 130 })).toBe('+1.3');
    expect(formatEval({ cp: -45 })).toBe('-0.5');
    expect(formatEval({ cp: 0 })).toBe('0.0');
    expect(formatEval({ cp: 9970, mate: 3 })).toBe('M3');
    expect(formatEval({ cp: -9980, mate: -2 })).toBe('-M2');
  });

  it('classifica pela chance de vitória perdida', () => {
    expect(classifyLoss(0.5)).toBe('excellent');
    expect(classifyLoss(3)).toBe('good');
    expect(classifyLoss(7)).toBe('inaccuracy');
    expect(classifyLoss(15)).toBe('mistake');
    expect(classifyLoss(40)).toBe('blunder');
  });
});

describe('aberturas', () => {
  it('todas as linhas da tabela são lances legais', () => {
    for (const opening of allOpenings()) {
      const chess = new Chess();
      for (const san of opening.moves) {
        expect(() => chess.move(san), `${opening.name.pt}: ${san}`).not.toThrow();
      }
    }
  });

  it('dá nome à abertura de uma partida', () => {
    const game = parsePgn('1. e4 c5 2. Nf3 d6 3. d4 cxd4 4. Nxd4 Nf6 5. Nc3 a6 6. Be3 e5');
    const fens = game.moves.map((m) => m.fen);
    expect(identifyOpening(fens)?.opening.name.en).toBe('Sicilian: Najdorf Variation');
    expect(bookPlies(fens)).toBe(10);
  });
});

describe('revisão de partida', () => {
  // Mate do pastor: as pretas erram feio no terceiro lance.
  const parsed = parsePgn('1. e4 e5 2. Bc4 Nc6 3. Qh5 Nf6 4. Qxf7#');
  const cps = [20, 30, 25, 20, 30, 40, 9990, 10000];
  const analysis: GameAnalysis = {
    gameId: 'x',
    depth: 12,
    createdAt: 0,
    positions: cps.map((cp, i) => ({
      cp,
      mate: i === 6 ? 1 : i === 7 ? 0 : undefined,
      best: i === 5 ? 'g7g6' : i === 6 ? 'h5f7' : undefined,
    })),
  };
  const review = reviewGame(parsed, analysis);

  it('marca o erro grave e o melhor lance que havia', () => {
    const blunder = review.moves[5];
    expect(blunder.san).toBe('Nf6');
    expect(blunder.class).toBe('blunder');
    expect(blunder.bestSan).toBe('g6');
    expect(review.moves[6].class).toBe('best');
  });

  it('resume a precisão de cada lado', () => {
    expect(review.w.accuracy).toBeGreaterThan(review.b.accuracy);
    expect(review.b.counts.blunder).toBe(1);
  });

  it('reconhece a fase pelo material', () => {
    expect(phaseOf(new Chess().fen(), 1)).toBe('open');
    expect(phaseOf('8/5k2/8/8/8/8/4K1P1/R7 w - - 0 1', 60)).toBe('end');
    expect(phaseOf('r2q1rk1/pp2bppp/2n1pn2/2pp4/3P1B2/2PBPN2/PP1N1PPP/R2QK2R w KQ - 4 8', 30)).toBe('mid');
  });
});

describe('PGN com relógio', () => {
  it('lê o tempo restante de cada lance', () => {
    const game = parsePgn('1. e4 {[%clk 0:02:58.5]} e5 {[%clk 0:02:59]} 2. Nf3 {[%clk 0:02:50]} *');
    expect(game.moves.map((m) => m.clock)).toEqual([178.5, 179, 170]);
  });
});
