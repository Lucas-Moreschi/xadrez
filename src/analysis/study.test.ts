import { describe, expect, it } from 'vitest';
import { dropLine, forkOf, newStudy, openLine, playInStudy, studyFromPgn, studyPgn } from './study';
import { parsePgn } from '../chess/pgn';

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

describe('caminhos no PGN', () => {
  const study = newStudy({ lines: [['e4', 'e5', 'Nf3', 'Nc6'], ['e4', 'c5', 'Nf3'], ['e4', 'e5', 'Nf3', 'Nf6', 'Nxe5'], ['d4']] });

  it('salva todos, entre parênteses, e lê de volta', () => {
    const pgn = studyPgn(study, { White: 'Brancas', Black: 'Pretas', Result: '*' });
    expect(pgn).toContain('1. e4 (1. d4) 1... e5 (1... c5 2. Nf3) 2. Nf3 Nc6 (2... Nf6 3. Nxe5) *');
    const back = studyFromPgn(pgn);
    expect(back.lines[0]).toEqual(study.lines[0]);
    expect(new Set(back.lines.map(String))).toEqual(new Set(study.lines.map(String)));
    // a biblioteca de partidas também precisa conseguir abrir
    expect(parsePgn(pgn).moves.map((move) => move.san)).toEqual(study.lines[0]);
  });
  it('posição montada com as pretas na vez', () => {
    const startFen = '4k3/8/8/8/8/8/3r4/K7 b - - 0 30';
    const pgn = studyPgn(newStudy({ startFen, lines: [['Rd3', 'Kb2'], ['Rd4']] }));
    expect(pgn).toContain('30... Rd3 (30... Rd4) 31. Kb2');
    expect(studyFromPgn(pgn)).toEqual({ startFen, lines: [['Rd3', 'Kb2'], ['Rd4']] });
  });
  it('comentários, sinais e variante ilegível não atrapalham', () => {
    expect(studyFromPgn('1. e4! {boa (muito)} e5 $1 (1... c5 {Siciliana}) (1... Nd4) 2. Nf3 *').lines).toEqual([['e4', 'e5', 'Nf3'], ['e4', 'c5']]);
  });
});
