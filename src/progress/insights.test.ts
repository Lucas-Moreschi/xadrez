import { Chess } from 'chess.js';
import { describe, expect, it } from 'vitest';
import type { GameAnalysis } from '../analysis/review';
import type { SavedGame } from '../storage/games';
import { buildInsights, combine, factsOf, type GameFacts } from './insights';

const MOVES = 'e4 e5 Nf3 Nc6 Bc4 Nd4 Nxe5 Qg5 Nxf7 Qxg2 Rf1 Qxe4+ Be2 Nf3#'.split(' ');
/** Italiana com cilada: as brancas erram ao tomar em e5. */
function sample(id: string, over: Partial<SavedGame> = {}): { game: SavedGame; analysis: GameAnalysis } {
  const chess = new Chess();
  for (const san of MOVES) chess.move(san);
  const game: SavedGame = { id, createdAt: Number(id), source: 'chesscom', white: 'a', black: 'b', result: '0-1', plies: MOVES.length, userColor: 'w', pgn: `[TimeControl "600"]\n\n${chess.pgn().replace(/^\[.*\]\n/gm, '').trim()}`, ...over };
  const cp = [30, 30, 30, 30, 30, 30, 90, -300, -300, -500, -500, -700, -700, -900, -1000];
  const best = ['e2e4', 'e7e5', 'g1f3', 'b8c6', 'f1c4', 'g8f6', 'f3d4', 'd8g5', 'c4f7', 'g5g2', 'h1f1', 'g2e4', 'c4e2', 'd4f3', ''];
  return { game, analysis: { gameId: id, depth: 14, createdAt: 0, positions: cp.map((value, i) => ({ cp: value, best: best[i] })) } };
}

describe('retrato das partidas', () => {
  it('juntar as contas guardadas dá o mesmo que contar tudo de novo', () => {
    const list = ['1', '2', '3'].map((id) => sample(id));
    const games = list.map((item) => item.game);
    const whole = buildInsights(games, new Map(list.map((item) => [item.game.id, item.analysis])));
    // o que vai para o banco e volta
    const facts = new Map(list.map((item) => [item.game.id, structuredClone(factsOf(item.game, item.analysis)!)] as [string, GameFacts]));
    expect(combine(games, facts)).toEqual(whole);
    expect(whole).toMatchObject({ games: 3, analyzed: 3, results: { win: 0, draw: 0, loss: 3 } });
    expect(whole.mistakes.length).toBeGreaterThan(0);
    expect(whole.mistakes[0]).toMatchObject({ gameId: '3', side: 'w' });
  });
  it('a mesma abertura de brancas e de pretas são duas linhas', () => {
    const [white, black] = [sample('1'), sample('2', { userColor: 'b' })];
    const { openings } = buildInsights([white.game, black.game], new Map([['1', white.analysis], ['2', black.analysis]]));
    expect(openings.map((item) => [item.color, item.games, item.score]).sort()).toEqual([
      ['b', 1, 1],
      ['w', 1, 0],
    ]);
  });
  it('partida sem análise conta no resultado, e não na precisão', () => {
    const { game } = sample('1');
    expect(buildInsights([game], new Map())).toMatchObject({ games: 1, analyzed: 0, accuracy: null, mistakes: [] });
  });
});
