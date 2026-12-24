import { Chess } from 'chess.js';
import { describe, expect, it } from 'vitest';
import { CLASSICS } from './classics';
import { ENDGAMES } from './endgames';
import { POSITIONS } from './positions';
import { REPERTOIRES } from './repertoires';

describe('repertórios', () => {
  for (const repertoire of REPERTOIRES) {
    for (const line of repertoire.lines) {
      it(`${repertoire.id}: ${line.name.pt}`, () => {
        const chess = new Chess();
        for (const san of line.moves.split(' ')) expect(() => chess.move(san), `${san} em ${line.moves}`).not.toThrow();
        // a linha termina depois de um lance do dono do repertório, ou da resposta que ele precisa conhecer
        expect(line.moves.split(' ').length).toBeGreaterThanOrEqual(12);
      });
    }
  }
});

describe('partidas clássicas', () => {
  for (const game of CLASSICS) {
    it(`${game.white} x ${game.black}`, () => {
      const chess = new Chess();
      const moves = game.moves.split(' ');
      for (const san of moves) expect(chess.move(san).san, san).toBe(san);
      if (moves[moves.length - 1].endsWith('#')) expect(chess.isCheckmate()).toBe(true);
      // quem deu o último lance é o herói
      expect(chess.turn()).not.toBe(game.hero);
    });
  }
});

describe('finais', () => {
  it('são posições válidas, com ids únicos', () => {
    expect(new Set(ENDGAMES.map((endgame) => endgame.id)).size).toBe(ENDGAMES.length);
    for (const endgame of ENDGAMES) expect(() => new Chess(endgame.fen)).not.toThrow();
  });
});

describe('jogue a posição', () => {
  it('são posições válidas, com ids únicos e lances citados possíveis', () => {
    expect(new Set(POSITIONS.map((position) => position.id)).size).toBe(POSITIONS.length);
    for (const position of POSITIONS) {
      const chess = new Chess(position.fen);
      expect(chess.isGameOver()).toBe(false);
      for (const [, san] of position.idea.pt.matchAll(/\[([^\]]+)\]/g)) expect(chess.moves(), position.id).toContain(san);
    }
  });
});
