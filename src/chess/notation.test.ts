import { describe, expect, it } from 'vitest';
import { Chess } from 'chess.js';
import { matchTyped } from './notation';

const typed = (text: string, fen?: string, lang: 'pt' | 'en' = 'pt') => matchTyped(text, new Chess(fen).moves({ verbose: true }), lang)?.san ?? null;

describe('lance digitado', () => {
  it('aceita o idioma da pessoa, inglês, casas e minúsculas', () => {
    expect(typed('Cf3')).toBe('Nf3');
    expect(typed('cf3')).toBe('Nf3');
    expect(typed('Nf3')).toBe('Nf3');
    expect(typed('g1f3')).toBe('Nf3');
    expect(typed(' e4 ')).toBe('e4');
    expect(typed('Cf3', undefined, 'en')).toBeNull();
  });
  it('separa bispo de peão pela maiúscula e recusa quando há dúvida', () => {
    const fen = '4k3/8/8/3p4/2p5/1P1B4/8/4K3 w - - 0 1';
    expect(typed('Bxc4', fen)).toBe('Bxc4');
    expect(typed('bc4', fen)).toBe('bxc4');
    expect(typed('BC4', fen)).toBeNull();
  });
  it('não confunde o R de rei em português com o de torre em inglês', () => {
    const fen = '7k/8/8/8/8/8/8/R3K3 w - - 0 1';
    expect(typed('Rd1', fen)).toBe('Kd1');
    expect(typed('Td1', fen)).toBe('Rd1');
    expect(typed('Rd1', fen, 'en')).toBe('Rd1');
  });
  it('aceita roque com zero e promoção sem o igual', () => {
    expect(typed('0-0', 'r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1')).toBe('O-O');
    expect(typed('a8D', '8/P6k/8/8/8/8/8/K7 w - - 0 1')).toBe('a8=Q');
    expect(typed('a8', '8/P6k/8/8/8/8/8/K7 w - - 0 1')).toBeNull();
  });
  it('recusa lance impossível e texto vazio', () => {
    expect(typed('Dh5')).toBeNull();
    expect(typed('  ')).toBeNull();
  });
});
