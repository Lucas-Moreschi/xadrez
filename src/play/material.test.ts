import { Chess } from 'chess.js';
import { describe, expect, it } from 'vitest';
import { replay } from '../chess/game';
import { hangingPiece, materialOf } from './material';

describe('material', () => {
  it('conta as capturas e a vantagem', () => {
    const { taken, diff } = materialOf(replay(['e4', 'd5', 'exd5', 'Qxd5', 'Nc3', 'Qe5+', 'Be2', 'Qxe2+']));
    expect(taken).toEqual({ w: ['p'], b: ['b', 'p'] });
    expect(diff).toBe(-3);
  });
  it('avisa da peça sem defesa e da atacada por outra mais barata', () => {
    expect(hangingPiece(replay(['e4', 'd5', 'Nc3', 'd4']), 'w')).toEqual({ square: 'c3', type: 'n' });
    expect(hangingPiece(replay(['e4', 'e5', 'Nf3']), 'b')).toEqual({ square: 'e5', type: 'p' });
  });
  it('não avisa de troca igual nem na posição inicial', () => {
    expect(hangingPiece(new Chess(), 'w')).toBeNull();
    expect(hangingPiece(replay(['e4', 'e5', 'Nf3', 'Nc6', 'Bb5']), 'b')).toBeNull();
  });
});
