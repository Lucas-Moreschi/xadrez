import { describe, expect, it } from 'vitest';
import type { GameAnalysis } from '../analysis/review';
import { buildPgn, parsePgn } from '../chess/pgn';
import type { SavedGame } from '../storage/games';
import { buildInsights } from './insights';
import { hasTimeProblem, lostOnTime, parseTimeControl, timedMoves, troubleLimit } from './timing';

const game = (over: Partial<SavedGame>): SavedGame => ({ id: 'g', createdAt: 1, source: 'chesscom', white: 'eu', black: 'x', result: '0-1', pgn: '', plies: 0, userColor: 'w', ...over });

describe('controle de tempo', () => {
  it('lê blitz, incremento e recusa o que não tem relógio de verdade', () => {
    expect(parseTimeControl('180')).toEqual({ base: 180, increment: 0, rhythm: 'blitz' });
    expect(parseTimeControl('900+10')).toEqual({ base: 900, increment: 10, rhythm: 'rapid' });
    expect(parseTimeControl('60')?.rhythm).toBe('bullet');
    for (const text of ['1/86400', '-', '?', '', undefined]) expect(parseTimeControl(text)).toBeNull();
  });
  it('apuro é 10% do tempo, entre 10 segundos e um minuto', () => {
    expect(troubleLimit(parseTimeControl('60')!)).toBe(10);
    expect(troubleLimit(parseTimeControl('300')!)).toBe(30);
    expect(troubleLimit(parseTimeControl('1800')!)).toBe(60);
  });
});

describe('tempo por lance', () => {
  const clocks = [178_000, 180_000, 170_500, 175_000];
  const pgn = buildPgn(['e4', 'e5', 'Nf3', 'Nc6'], { TimeControl: '180+2' }, clocks);

  it('o relógio da partida contra bot vai para o PGN e volta igual', () => {
    expect(parsePgn(pgn).moves.map((move) => move.clock)).toEqual([178, 180, 170.5, 175]);
  });
  it('desconta o incremento', () => {
    const time = parseTimeControl('180+2')!;
    expect(timedMoves(parsePgn(pgn), 'w', time)!.map((move) => move.spent)).toEqual([4, 9.5]);
    expect(timedMoves(parsePgn(pgn), 'b', time)!.map((move) => move.spent)).toEqual([2, 7]);
  });
  it('sem anotação de relógio não inventa', () => {
    expect(timedMoves(parsePgn('1. e4 e5 2. Nf3'), 'w', parseTimeControl('180')!)).toBeNull();
    expect(buildPgn(['e4'], {}, [1, 2])).not.toContain('%clk');
  });
});

describe('derrota por tempo', () => {
  it('reconhece Chess.com, Lichess e as partidas do app', () => {
    expect(lostOnTime(game({ pgn: '[Termination "fulano won on time"]' }))).toBe(true);
    expect(lostOnTime(game({ pgn: '[Termination "Time forfeit"]' }))).toBe(true);
    expect(lostOnTime(game({ pgn: '[Termination "fulano won by resignation"]' }))).toBe(false);
    expect(lostOnTime(game({ reason: 'time' }))).toBe(true);
    expect(lostOnTime(game({ result: '1-0', pgn: '[Termination "eu won on time"]' }))).toBe(false);
    expect(lostOnTime(game({}))).toBeNull();
  });
});

describe('relatório', () => {
  // As brancas gastam 100 s em 2.Qh5 e jogam 3.Qxe5 no apuro.
  const moves = ['e4', 'e5', 'Qh5', 'Nc6', 'Qxe5+', 'Nxe5'];
  const pgn = buildPgn(moves, { TimeControl: '120', Result: '0-1', Termination: 'x won on time' }, [115_000, 119_000, 8_000, 110_000, 5_000, 100_000]);
  const cps = [30, 30, 30, 0, 0, -900, -900];
  const analysis: GameAnalysis = { gameId: 'g', depth: 10, createdAt: 1, positions: cps.map((cp) => ({ cp })) };
  const saved = game({ pgn, plies: 6 });

  it('separa calma e apuro, conta lance demorado e derrota na seta', () => {
    const { timing } = buildInsights([saved], new Map([['g', analysis]]));
    const stats = timing.bullet!;
    expect(stats.games).toBe(1);
    expect(stats.phases.open).toEqual({ seconds: 115, moves: 3 });
    expect(stats.long.moves).toBe(1);
    expect(stats.trouble).toEqual({ moves: 1, errors: 1 });
    expect(stats.calm).toEqual({ moves: 2, errors: 0 });
    expect(stats).toMatchObject({ losses: 1, timeLosses: 1, timeLossesReviewed: 1, timeLossesFine: 0 });
    expect(hasTimeProblem(stats)).toBe(false);
  });
  it('sem análise ainda conta a derrota, e sem relógio não cria ritmo', () => {
    expect(buildInsights([saved], new Map()).timing.bullet).toMatchObject({ games: 0, timeLosses: 1 });
    expect(buildInsights([game({ pgn: '[TimeControl "1/86400"]\n\n1. e4 0-1' })], new Map()).timing).toEqual({});
  });
});
