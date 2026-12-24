import { describe, expect, it } from 'vitest';
import { parseBackup } from './backup';

const good = { app: 'xadrez', version: 1, createdAt: 1, data: [['lesson', 'n0-01', { done: true }]], games: [{ id: 'a', pgn: '1. e4', createdAt: 1 }] };

describe('cópia de segurança', () => {
  it('aceita um arquivo deste app', () => {
    expect(parseBackup(JSON.stringify(good)).games).toHaveLength(1);
  });
  it('recusa outros arquivos e gavetas desconhecidas', () => {
    for (const bad of ['oi', '[]', '{}', JSON.stringify({ ...good, version: 2 }), JSON.stringify({ ...good, data: [['_chg', 'x', {}]] }), JSON.stringify({ ...good, games: [{ id: 1 }] })]) {
      expect(() => parseBackup(bad)).toThrow('invalid');
    }
  });
});
