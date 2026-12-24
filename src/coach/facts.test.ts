import { describe, expect, it } from 'vitest';
import { reviewGame } from '../analysis/review';
import { buildPgn, parsePgn } from '../chess/pgn';
import type { SavedGame } from '../storage/games';
import { gameFacts, moveFacts, positionFacts } from './facts';

// Partida que começa numa posição montada, com a vez das pretas no lance 40.
const parsed = parsePgn(buildPgn(['Kd7', 'e4'], { FEN: '4k3/8/8/8/8/8/4P3/4K3 b - - 0 40' }));
const analysis = { gameId: 'x', depth: 12, createdAt: 0, positions: [{ cp: 0, best: 'e8d8' }, { cp: 300, best: 'e2e3' }, { cp: 300 }] };
const review = reviewGame(parsed, analysis);

describe('fatos para o treinador', () => {
  it('o número do lance é o da planilha', () => {
    expect(moveFacts(parsed, analysis, review, 1)).toMatchObject({ mover: 'Black', moveNumber: 40 });
    expect(moveFacts(parsed, analysis, review, 2)).toMatchObject({ mover: 'White', moveNumber: 41 });
    expect(positionFacts(parsed, analysis, review, 0).moveNumber).toBe(40);
    expect(gameFacts({ result: '*' } as SavedGame, parsed, analysis, review).keyMoments[0]).toMatchObject({ played: 'Kd7', moveNumber: 40 });
  });
  it('diz de que lado a pessoa jogou, ou que não se sabe', () => {
    expect(moveFacts(parsed, analysis, review, 1, 'w').player).toBe('White');
    expect(positionFacts(parsed, analysis, review, 1, 'b').player).toBe('Black');
    expect(moveFacts(parsed, analysis, review, 1).player).toContain('unknown');
  });
  it('sem lances de um lado, não inventa precisão zero', () => {
    const one = parsePgn('1. e4 *');
    const data = { ...analysis, positions: [{ cp: 0 }, { cp: 0 }] };
    expect(gameFacts({ result: '*' } as SavedGame, one, data, reviewGame(one, data)).black.accuracy).toBeUndefined();
  });
});
