import { describe, expect, it } from 'vitest';
import { canAnalyze, moveNumberOf, pliesBefore, positionProblem } from './position';

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

describe('posição colada', () => {
  it.each([
    ['boa', START, null, true],
    ['com espaços em volta', `  ${START} `, null, true],
    ['texto qualquer', 'oi', 'invalid', false],
    ['sem um rei', '8/8/8/8/8/8/8/K7 w - - 0 1', 'invalid', false],
    ['torre branca dando xeque com a vez das brancas', '4k3/8/8/8/8/8/4R3/K7 w - - 0 1', 'check', false],
    ['torre preta dando xeque com a vez das pretas', '4k3/8/8/8/8/8/4r3/4K2R b - - 0 1', 'check', false],
    ['nove peões', '4k3/8/8/8/8/P7/PPPPPPPP/4K3 w - - 0 1', 'pieces', false],
    ['afogado', '7k/5Q2/6K1/8/8/8/8/8 b - - 0 1', 'over', true],
    ['xeque-mate', 'R5k1/5ppp/8/8/8/8/8/K7 b - - 0 1', 'over', true],
  ] as const)('%s', (_, fen, problem, analyzable) => {
    expect(positionProblem(fen)).toBe(problem);
    expect(canAnalyze(fen)).toBe(analyzable);
  });
});

it('a numeração segue o número e a vez do FEN', () => {
  expect(moveNumberOf(START, 1)).toEqual({ number: 1, side: 'w' });
  expect(moveNumberOf(START, 4)).toEqual({ number: 2, side: 'b' });
  const black = '4k3/8/8/8/8/8/4P3/4K3 b - - 0 40';
  expect(pliesBefore(black)).toBe(79);
  expect(moveNumberOf(black, 1)).toEqual({ number: 40, side: 'b' });
  expect(moveNumberOf(black, 2)).toEqual({ number: 41, side: 'w' });
});
