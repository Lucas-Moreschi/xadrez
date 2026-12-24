import { Chess } from 'chess.js';
import { describe, expect, it } from 'vitest';
import { allOpenings } from '../chess/openings';
import { REPERTOIRES } from '../train/repertoires';
import { entryMoves, pickPlanned, plannedMoves, type OpeningPlan } from './openingPlan';

const plan = (side: 'w' | 'b', ...lines: string[]): OpeningPlan => ({ id: 'x', name: { pt: 'x', en: 'x' }, side, lines });
const fenAfter = (moves: string) => {
  const chess = new Chess();
  for (const move of moves.split(' ').filter(Boolean)) chess.move(move);
  return chess.fen();
};

describe('bot com abertura escolhida', () => {
  const caro = plan('b', 'e4 c6 d4 d5 Nc3 dxe4', 'e4 c6 d4 d5 e5 Bf5', 'e4 c6 Nc3 d5');

  it('segue as linhas e sorteia onde elas se dividem', () => {
    expect(pickPlanned(caro, fenAfter('e4'))).toBe('c6');
    expect(plannedMoves(caro, fenAfter('e4 c6 d4 d5')).sort()).toEqual(['Nc3', 'e5']);
    expect(pickPlanned(caro, fenAfter('e4 c6 d4 d5'), () => 0.99)).toBe('e5');
  });
  it('fora das linhas, ou depois delas, devolve null e o bot joga sozinho', () => {
    expect(pickPlanned(caro, fenAfter('d4'))).toBeNull();
    expect(pickPlanned(caro, fenAfter('e4 c6 Nc3 d5'))).toBeNull();
  });
  it('reconhece a posição por outra ordem de lances', () => {
    expect(pickPlanned(caro, fenAfter('d4 c6 e4'))).toBe('d5');
  });
  it('mostra como entrar na abertura', () => {
    expect(entryMoves(caro)).toEqual(['e4', 'c6']);
    expect(entryMoves(plan('w', 'e4 e5', 'd4 d5'))).toEqual([]);
  });
  it('todas as linhas prontas e as aberturas com nome são jogáveis', () => {
    for (const item of REPERTOIRES) expect(pickPlanned(plan(item.side, ...item.lines.map((line) => line.moves)), fenAfter(''))).toBeTruthy();
    for (const { moves } of allOpenings()) expect(entryMoves(plan('w', moves.join(' ')))).toEqual(moves.slice(0, 10));
  });
});
