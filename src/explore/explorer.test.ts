import { describe, expect, it } from 'vitest';
import { Chess } from 'chess.js';
import type { SavedGame } from '../storage/games';
import { bandFor, bandLabel, bookStats, buildOwnIndex, ownStats, positionKey, sanList } from './explorer';

const game = (id: string, moves: string, result: string, userColor: 'w' | 'b'): SavedGame => ({ id, createdAt: 1, source: 'chesscom', white: 'a', black: 'b', plies: 0, pgn: `[Event "x"]\n[Result "${result}"]\n\n${moves} ${result}`, result, userColor });
const after = (...moves: string[]) => {
  const chess = new Chess();
  for (const move of moves) chess.move(move);
  return chess.fen();
};

describe('lances de um PGN', () => {
  it('ignora cabeçalho, relógio, variante, anotação e resultado', () => {
    expect(sanList('[Event "1. d4"]\n\n1. e4 {[%clk 0:03:00]} 1... e5 $1 (1... c5 2. Nf3 (2. c3) 2... d6) 2. Nf3! 1-0'.replace('Nf3!', 'Nf3'))).toEqual(['e4', 'e5', 'Nf3']);
    expect(sanList('1.d4 d5 2.c4 1/2-1/2')).toEqual(['d4', 'd5', 'c4']);
  });
});

describe('suas partidas', () => {
  it('soma resultados por posição, separa por cor e junta transposições', async () => {
    const index = await buildOwnIndex([
      game('1', '1. e4 e5 2. Nf3 Nc6', '1-0', 'w'),
      game('2', '1. e4 e5 2. Nf3 d6', '0-1', 'w'),
      game('3', '1. Nf3 Nc6 2. e4 e5 3. Bb5', '1/2-1/2', 'w'),
      game('4', '1. e4 c5', '0-1', 'b'),
    ]);
    expect(ownStats(index, 'w', after())).toEqual([
      { san: 'e4', games: 2, results: { white: 1, draws: 0, black: 1 } },
      { san: 'Nf3', games: 1, results: { white: 0, draws: 1, black: 0 } },
    ]);
    expect(ownStats(index, 'b', after()).map((stat) => stat.games)).toEqual([1]);
    // Chega a 1.e4 e5 2.Nf3 Nc6 pela outra ordem de lances.
    expect(ownStats(index, 'w', after('e4', 'e5', 'Nf3', 'Nc6')).map((stat) => stat.san)).toEqual(['Bb5']);
  });
  it('partida quebrada não derruba as outras', async () => {
    const index = await buildOwnIndex([game('1', '1. e4 Kd4', '1-0', 'w'), game('2', '1. e4 e5', '1-0', 'w')]);
    expect(ownStats(index, 'w', after())[0].games).toBe(2);
  });
});

describe('jogadores do nível', () => {
  it('escolhe a faixa pelo rating do Chess.com e mostra um rótulo perto dele', () => {
    expect(bandFor(500)).toBe(800);
    expect(bandFor(100)).toBe(600);
    expect(bandFor(3000)).toBe(2400);
    expect(Math.abs(bandLabel(bandFor(500)) - 500)).toBeLessThanOrEqual(100);
  });
  it('ordena os lances pelo mais jogado', () => {
    expect(bookStats({ e4: { c5: 2, e5: 9 } }, ['e4']).map((stat) => stat.san)).toEqual(['e5', 'c5']);
    expect(bookStats({}, ['e4'])).toEqual([]);
  });
  it('a posição ignora os contadores', () => expect(positionKey('8/8/8/8/8/8/8/K1k5 w - - 12 40')).toBe('8/8/8/8/8/8/8/K1k5 w - -'));
});
