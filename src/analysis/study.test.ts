import { describe, expect, it } from 'vitest';
import { dropLine, forkOf, newStudy, openLine, playInStudy } from './study';

const play = (study = newStudy(), ...moves: string[]) => moves.reduce((s, m) => playInStudy(s, { from: m.slice(0, 2), to: m.slice(2, 4) }), study);

describe('caminhos da análise', () => {
  const main = play(undefined, 'd2d4', 'd7d5', 'c2c4');
  const forked = play({ ...main, cursor: 1 }, 'g8f6', 'c2c4');

  it('lance diferente no meio abre outro caminho sem apagar o primeiro', () => {
    expect(forked.lines).toEqual([['d4', 'd5', 'c4'], ['d4', 'Nf6', 'c4']]);
    expect(forked).toMatchObject({ active: 1, cursor: 3 });
    expect(forkOf(forked, 1)).toBe(1);
  });
  it('repetir um lance conhecido volta ao caminho que já existe', () => {
    const back = play({ ...forked, cursor: 1 }, 'd7d5');
    expect(back.lines).toHaveLength(2);
    expect(back).toMatchObject({ active: 0, cursor: 2 });
  });
  it('trocar e apagar caminhos', () => {
    expect(openLine(forked, 0)).toMatchObject({ active: 0, cursor: 2 });
    expect(dropLine(forked, 1)).toMatchObject({ lines: [['d4', 'd5', 'c4']], active: 0, cursor: 1 });
    expect(dropLine(forked, 0)).toMatchObject({ lines: [['d4', 'Nf6', 'c4']], active: 0, cursor: 3 });
    expect(dropLine(main, 0)).toBe(main);
  });
  it('lance ilegal não muda nada', () => {
    expect(play(main, 'a1a5')).toBe(main);
  });
});
