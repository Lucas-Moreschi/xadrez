import { describe, expect, it } from 'vitest';
import { Chess } from 'chess.js';
import { pointed, toTask } from './calculation';
import type { Puzzle } from './puzzles';

describe('Pensar à frente', () => {
  // duas torres na coluna livre: Ta8 e Tb8 dão mate
  const task = { finalFen: '6k1/5ppp/8/8/8/8/1R3PPP/R5K1 w - - 0 1', answer: 'a1a8' };
  it('outro mate também vale', () => {
    expect(new Chess(task.finalFen).move('Rb8').san).toBe('Rb8#');
    expect(pointed(task, 'a1', 'a8')).toEqual({ uci: 'a1a8', right: true });
    expect(pointed(task, 'b2', 'b8')).toEqual({ uci: 'b2b8', right: true });
  });
  it('lance que não dá mate é errado, e o impossível é dito à parte', () => {
    expect(pointed(task, 'a1', 'a7')).toEqual({ uci: 'a1a7', right: false });
    expect(pointed(task, 'a1', 'h5')).toBeNull();
  });
  it('monta a linha a imaginar e recusa a curta demais', () => {
    const puzzle = { id: 'x', fen: '6k1/5ppp/8/8/8/8/r4PPP/1R4K1 b - - 0 1', moves: ['a2a8', 'b1a1', 'a8d8', 'g2g3'], rating: 600, themes: [] } as unknown as Puzzle;
    expect(toTask(puzzle)).toMatchObject({ side: 'w', answer: 'g2g3', answerSan: 'g3' });
    expect(toTask({ ...puzzle, moves: ['a2a8', 'b1a1'] })).toBeNull();
  });
});
