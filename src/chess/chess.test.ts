import { describe, expect, it } from 'vitest';
import { categoryOf, createClock, findTimeControl, formatClock, press, stopClock, timeLeft } from './clock';
import { canMate, destsOf, isPromotion, outcomeOf, outcomeOnTime, replay, uciToMove } from './game';
import { localizeSan } from './notation';
import { buildPgn, parsePgn, splitPgn } from './pgn';
import { Chess } from 'chess.js';

describe('notação', () => {
  it('troca as letras das peças para português', () => {
    expect(localizeSan('Nf3', 'pt')).toBe('Cf3');
    expect(localizeSan('Kxe2', 'pt')).toBe('Rxe2');
    expect(localizeSan('Rad1+', 'pt')).toBe('Tad1+');
    expect(localizeSan('Qh5#', 'pt')).toBe('Dh5#');
    expect(localizeSan('e8=Q+', 'pt')).toBe('e8=D+');
    expect(localizeSan('Bb5', 'pt')).toBe('Bb5');
  });
  it('não mexe em roque, peões nem no inglês', () => {
    expect(localizeSan('O-O-O', 'pt')).toBe('O-O-O');
    expect(localizeSan('exd5', 'pt')).toBe('exd5');
    expect(localizeSan('Nf3', 'en')).toBe('Nf3');
  });
});

describe('relógio', () => {
  it('classifica os ritmos', () => {
    expect(categoryOf(findTimeControl('none'))).toBe('none');
    expect(categoryOf(findTimeControl('1+0'))).toBe('bullet');
    expect(categoryOf(findTimeControl('3+2'))).toBe('blitz');
    expect(categoryOf(findTimeControl('10+0'))).toBe('rapid');
    expect(categoryOf(findTimeControl('60+30'))).toBe('classical');
  });
  it('desconta o tempo de quem joga e soma o incremento', () => {
    let clock = createClock(findTimeControl('3+2'), 1000)!;
    expect(timeLeft(clock, 'w', 5000)).toBe(176_000);
    expect(timeLeft(clock, 'b', 5000)).toBe(180_000);
    clock = press(clock, 5000);
    expect(clock.active).toBe('b');
    expect(clock.remaining.w).toBe(178_000);
    expect(timeLeft(clock, 'b', 15_000)).toBe(170_000);
  });
  it('não fica negativo e para', () => {
    const clock = createClock(findTimeControl('1+0'), 0)!;
    expect(timeLeft(clock, 'w', 999_999)).toBe(0);
    const stopped = stopClock(clock, 10_000);
    expect(stopped.active).toBeNull();
    expect(timeLeft(stopped, 'w', 999_999)).toBe(50_000);
  });
  it('sem relógio não cria estado', () => {
    expect(createClock(findTimeControl('none'), 0)).toBeNull();
  });
  it('formata o tempo', () => {
    expect(formatClock(180_000)).toBe('3:00');
    expect(formatClock(59_001)).toBe('1:00');
    expect(formatClock(19_940)).toBe('0:19.9');
    expect(formatClock(0)).toBe('0:00.0');
    expect(formatClock(3_600_000)).toBe('1:00:00');
  });
});

describe('PGN que vem de fora', () => {
  it('aspas no nome não estragam a partida guardada', () => {
    const pgn = buildPgn(['e4', 'e5'], { White: 'Ana "Rainha" Lima', Black: 'Beto', Result: '*' });
    expect(parsePgn(pgn).headers.White).toBe("Ana 'Rainha' Lima");
  });
  it('guarda a peça da promoção', () => {
    const pgn = buildPgn(['c8=R'], { FEN: '8/k1P5/8/K7/8/8/8/8 w - - 0 1' });
    expect(parsePgn(pgn).moves[0]).toMatchObject({ from: 'c7', to: 'c8', promotion: 'r' });
  });
  it('dois comentários no mesmo lance', () => {
    const { moves } = parsePgn('1. e4 {[%clk 0:02:58.9]} {bom lance} e5 *');
    expect(moves.map((move) => move.san)).toEqual(['e4', 'e5']);
    expect(moves[0].clock).toBe(178.9);
  });
  it('separa partidas sem linha em branco ou sem cabeçalho', () => {
    expect(splitPgn('[White "A"]\n1. e4 e5 1-0\n[White "B"]\n1. d4 d5 0-1')).toHaveLength(2);
    expect(splitPgn('1. e4 e5 1-0\n1. d4 d5 0-1\n\n1. c4 *')).toEqual(['1. e4 e5 1-0', '1. d4 d5 0-1', '1. c4 *']);
    expect(splitPgn('[White "A"]\r\n\r\n1. e4 e5\r\n2. Nf3 1-0\r\n\r\n[White "B"]\r\n\r\n1. d4 *')).toHaveLength(2);
    expect(splitPgn('1. e4 {\n\n[%clk 0:01:00]} e5 1-0')).toHaveLength(1);
  });
});

describe('regras', () => {
  it('lista os destinos legais', () => {
    const dests = destsOf(new Chess());
    expect(dests.size).toBe(10);
    expect(dests.get('e2')).toEqual(['e3', 'e4']);
    expect(dests.get('g1')?.sort()).toEqual(['f3', 'h3']);
  });
  it('reconhece promoção', () => {
    const chess = new Chess('8/4P3/8/8/8/8/k6K/8 w - - 0 1');
    expect(isPromotion(chess, 'e7', 'e8')).toBe(true);
    expect(isPromotion(chess, 'h2', 'h3')).toBe(false);
  });
  it('detecta mate, afogamento e partida em andamento', () => {
    expect(outcomeOf(replay(['f3', 'e5', 'g4', 'Qh4#']))).toEqual({ result: '0-1', reason: 'checkmate', winner: 'b' });
    expect(outcomeOf(new Chess('7k/5Q2/6K1/8/8/8/8/8 b - - 0 1'))).toEqual({
      result: '1/2-1/2',
      reason: 'stalemate',
      winner: null,
    });
    expect(outcomeOf(new Chess('8/8/8/8/8/2k5/8/K7 w - - 0 1'))?.reason).toBe('insufficient');
    expect(outcomeOf(replay(['e4']))).toBeNull();
  });
  it('detecta repetição tripla', () => {
    const moves = ['Nf3', 'Nf6', 'Ng1', 'Ng8', 'Nf3', 'Nf6', 'Ng1', 'Ng8'];
    expect(outcomeOf(replay(moves))?.reason).toBe('threefold');
  });
  it('queda de seta: vence quem pode dar mate, senão empata', () => {
    const rook = new Chess('8/8/8/8/8/2k5/r7/K7 w - - 0 1');
    expect(canMate(rook, 'b')).toBe(true);
    expect(canMate(rook, 'w')).toBe(false);
    expect(outcomeOnTime(rook, 'w')).toEqual({ result: '0-1', reason: 'time', winner: 'b' });
    expect(outcomeOnTime(rook, 'b')).toEqual({ result: '1/2-1/2', reason: 'timeInsufficient', winner: null });
    const knight = new Chess('8/8/8/8/8/2k5/n7/K7 w - - 0 1');
    expect(outcomeOnTime(knight, 'w').reason).toBe('timeInsufficient');
  });
  it('converte lance UCI', () => {
    expect(uciToMove('e2e4')).toEqual({ from: 'e2', to: 'e4' });
    expect(uciToMove('e7e8q')).toEqual({ from: 'e7', to: 'e8', promotion: 'q' });
  });
});

describe('PGN', () => {
  it('escreve e lê de volta a mesma partida', () => {
    const moves = ['e4', 'e5', 'Nf3', 'Nc6', 'Bb5', 'a6'];
    const pgn = buildPgn(moves, { White: 'Ana', Black: 'Motor', Result: '*' });
    expect(pgn).toContain('[White "Ana"]');
    const game = parsePgn(pgn);
    expect(game.moves.map((m) => m.san)).toEqual(moves);
    expect(game.headers.Black).toBe('Motor');
    expect(game.moves[0]).toMatchObject({ from: 'e2', to: 'e4' });
    expect(game.startFen).toBe(new Chess().fen());
  });
  it('separa várias partidas de um arquivo', () => {
    const one = '[Event "A"]\n[Result "1-0"]\n\n1. e4 e5 1-0';
    const two = '[Event "B"]\r\n[Result "0-1"]\r\n\r\n1. d4 d5 0-1';
    const parts = splitPgn(`${one}\n\n${two}\n`);
    expect(parts).toHaveLength(2);
    expect(parsePgn(parts[1]).headers.Event).toBe('B');
  });
  it('recusa texto que não é PGN', () => {
    expect(() => parsePgn('isto não é uma partida')).toThrow();
    expect(() => parsePgn('')).toThrow();
  });
});
