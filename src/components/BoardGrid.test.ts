import { Chess } from 'chess.js';
import { describe, expect, it } from 'vitest';
import { translate, type I18n } from '../i18n';
import { describeChange, piecesOf } from './BoardGrid';

const i18n: Pick<I18n, 't'> = { t: (key, params) => translate('pt', key, params) };

describe('tabuleiro para quem não o vê', () => {
  it('sabe a peça de cada casa', () => {
    const pieces = piecesOf(new Chess().fen());
    expect(pieces.size).toBe(32);
    expect(pieces.get('e1')).toBe('wk');
    expect(pieces.get('d8')).toBe('bq');
    expect(pieces.get('e4')).toBeUndefined();
  });
  it('conta o lance, a captura, o mate e de quem é a vez', () => {
    const chess = new Chess();
    const before = chess.fen();
    chess.move('e4');
    const said = describeChange(i18n, before, { fen: chess.fen(), lastMove: ['e2', 'e4'], yourTurn: true });
    expect(said).toMatch(/peão branco.*e2.*e4.*sua vez/i);

    const mate = new Chess('r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 0 1');
    const start = mate.fen();
    mate.move('Qxf7#');
    expect(describeChange(i18n, start, { fen: mate.fen(), lastMove: ['h5', 'f7'], check: true, mate: true, yourTurn: false })).toMatch(/dama branca.*captura.*f7.*mate/i);
  });
  it('fica calado quando a posição muda sem um lance', () => {
    const chess = new Chess();
    chess.move('e4');
    const after = chess.fen();
    expect(describeChange(i18n, after, { fen: new Chess().fen() })).toBe('');
    // voltou um lance: o "último lance" que sobra já estava no tabuleiro
    chess.move('e5');
    expect(describeChange(i18n, chess.fen(), { fen: after, lastMove: ['e2', 'e4'] })).toBe('');
  });
});
