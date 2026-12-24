import { Chess } from 'chess.js';
import { describe, expect, it } from 'vitest';
import { replay } from '../chess/game';
import { allowsMate, givesAway, hangingPiece, materialOf } from './material';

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
  it('só conta captura que as regras permitem', () => {
    // O cavalo de e7 está cravado pela torre: não pode tomar o bispo.
    expect(hangingPiece(new Chess('4k3/4n3/2B5/8/8/8/8/4RK2 w - - 0 1'), 'w')).toBeNull();
    // Duas torres atacam e o rei não pode retomar.
    expect(hangingPiece(new Chess('3rk3/3r4/8/8/3R4/3K4/8/8 w - - 0 1'), 'w')).toEqual({ square: 'd4', type: 'r' });
  });
});

describe('aviso antes de confirmar o lance', () => {
  const move = (from: string, to: string, promotion?: 'q' | 'n') => ({ from, to, promotion });
  it('diz qual peça se perde, onde e quem captura', () => {
    expect(givesAway(replay(['e4', 'e5']), move('d1', 'g4'))).toBeNull();
    expect(givesAway(replay(['e4', 'e5', 'Nf3', 'Nc6']), move('f3', 'g5'))).toEqual({ type: 'n', square: 'g5', by: 'q', from: 'd8' });
  });
  it('avisa da peça que ficou para trás', () => {
    expect(givesAway(replay(['e4', 'd5', 'Nc3', 'd4']), move('a2', 'a3'))).toEqual({ type: 'n', square: 'c3', by: 'p', from: 'd4' });
  });
  it('não avisa de troca igual, de captura que compensa nem de perda sem saída', () => {
    expect(givesAway(replay(['e4', 'e5', 'Nf3', 'Nc6', 'Bb5', 'a6']), move('b5', 'c6'))).toBeNull();
    expect(givesAway(new Chess('3qk3/8/8/3r4/8/8/8/3QK3 w - - 0 1'), move('d1', 'd5'))).not.toBeNull();
    expect(givesAway(new Chess('q3k3/8/8/3r4/4P3/8/8/4K3 w - - 0 1'), move('e4', 'd5'))).toBeNull();
    // O cavalo do canto está cercado: qualquer lance o perde.
    expect(givesAway(new Chess('n3k3/8/1K6/8/8/8/8/8 b - - 0 1'), move('e8', 'e7'))).toBeNull();
  });
  it('não muda o tabuleiro recebido', () => {
    const chess = replay(['e4', 'e5', 'Nf3', 'Nc6']);
    const fen = chess.fen();
    givesAway(chess, move('f3', 'g5'));
    expect(chess.fen()).toBe(fen);
    expect(chess.history()).toHaveLength(4);
  });
  it('mate na resposta', () => {
    expect(allowsMate(replay(['f3', 'e5']), move('g2', 'g4'))).toBe(true);
    expect(allowsMate(replay(['f3', 'e5']), move('e2', 'e4'))).toBe(false);
  });
});
