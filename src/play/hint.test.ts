import { Chess } from 'chess.js';
import { describe, expect, it } from 'vitest';
import { replay } from '../chess/game';
import { GUIDED_GAME, tipFor } from './guide';
import { dangerOf, whyMove } from './hint';
import { findBot } from '../bots/ladder';

describe('peça em perigo', () => {
  it('diz quem ataca e manda capturar quando dá', () => {
    // o cavalo de e5 é atacado pelo peão de d6
    const danger = dangerOf(replay(['e4', 'd6', 'Nf3', 'a6', 'Ne5', 'h6']), 'w')!;
    expect(danger).toMatchObject({ square: 'e5', from: 'd6', warn: { data: { by: 'the:p', piece: 'your:n', from: 'd6', square: 'e5' } } });
    expect(danger.advice.key).toBe('danger.leave');
  });
  it('defender resolve quando quem ataca vale o mesmo', () => {
    const danger = dangerOf(new Chess('4k3/8/8/3r4/8/8/3R4/7K w - - 0 1'), 'w')!;
    expect(danger).toMatchObject({ square: 'd2', from: 'd5' });
    expect(danger.advice.key).toBe('danger.take');
    const far = dangerOf(new Chess('4k3/8/8/8/5b2/8/3N4/7K w - - 0 1'), 'w')!;
    expect(far.advice.key).toBe('danger.guard');
  });
  it('nada em perigo na posição inicial', () => expect(dangerOf(new Chess(), 'w')).toBeNull());
});

describe('motivo da dica', () => {
  const why = (fen: string, uci: string, mate?: number) => whyMove(new Chess(fen), uci, mate).key;
  it.each([
    ['r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/5Q2/PPPP1PPP/RNB1K1NR w KQkq - 0 4', 'f3f7', 'why.mate'],
    ['4k3/P7/8/8/8/8/8/4K3 w - - 0 1', 'a7a8q', 'why.promote'],
    ['4k3/8/8/3q4/8/8/3R4/4K3 w - - 0 1', 'd2d5', 'why.win'],
    ['r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 0 4', 'e1g1', 'why.castle'],
    [new Chess().fen(), 'g1f3', 'why.develop'],
    [new Chess().fen(), 'e2e4', 'why.center'],
    [new Chess().fen(), 'a2a3', 'why.best'],
    // o peão de d6 ataca o cavalo
    ['rnbqkbnr/1pp1ppp1/p2p3p/4N3/4P3/8/PPPP1PPP/RNBQKB1R w KQkq - 0 4', 'e5f3', 'why.escape'],
  ])('%s %s', (fen, uci, key) => expect(why(fen, uci)).toBe(key));
  it('mate mais adiante', () => expect(why('4k3/8/8/8/8/8/3R4/4K3 w - - 0 1', 'd2d7', 5)).toBe('why.mateIn'));
  it('não muda a posição consultada', () => {
    const chess = new Chess();
    whyMove(chess, 'g1f3');
    expect(chess.fen()).toBe(new Chess().fen());
  });
});

describe('primeira partida guiada', () => {
  it('é contra o Tico, sem relógio e com ajuda', () => {
    expect(findBot(GUIDED_GAME.bot)?.name).toBe('Tico');
    expect(GUIDED_GAME).toMatchObject({ timeControl: 'none', assisted: true, guided: true });
  });
  it('dá a orientação do momento, uma por vez', () => {
    expect(tipFor(new Chess(), 'w')).toEqual({ id: 'move', at: 'e2e4' });
    expect(tipFor(replay(['e4', 'e5']), 'w')?.id).toBe('look');
    expect(tipFor(replay(['e4', 'e5', 'Nf3', 'Nc6']), 'w')?.id).toBe('develop');
    expect(tipFor(replay(['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5']), 'w')).toEqual({ id: 'castle', at: 'e1g1' });
    expect(tipFor(replay(['e4', 'f6', 'd4', 'g5']), 'w')?.id).toBe('mate');
    expect(tipFor(replay(['e4', 'e5', 'Nf3', 'Qg5']), 'w')?.id).toBe('free');
    expect(tipFor(replay(['e4', 'd5', 'exd5', 'Qxd5', 'a3', 'Qe5+']), 'w')?.id).toBe('check');
  });
  it('fechada, não volta; e some fora da vez', () => {
    expect(tipFor(new Chess(), 'w', ['move'])?.id).not.toBe('move');
    expect(tipFor(new Chess(), 'w', ['all'])).toBeNull();
    expect(tipFor(replay(['e4']), 'w')).toBeNull();
  });
});
