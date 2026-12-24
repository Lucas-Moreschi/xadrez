import { describe, expect, it } from 'vitest';
import { localizeSan } from '../chess/notation';
import { translate, type I18n } from '../i18n';
import * as messages from '../i18n/messages/explain';
import { explainMove, explainText } from './explain';
import { MATE_CP, type PositionEval } from './score';

const pt: Pick<I18n, 't' | 'san'> = { t: (key, params) => translate('pt', key, params), san: (san) => localizeSan(san, 'pt') };
const pv = (line: string) => line.split(' ');
const at = (cp: number, line = ''): PositionEval => ({ cp, pv: pv(line), best: pv(line)[0] });
const mate = (n: number, line: string): PositionEval => ({ ...at(n > 0 ? MATE_CP - n * 10 : -MATE_CP - n * 10, line), mate: n });
const say = (fenBefore: string, move: string, before: PositionEval, after: PositionEval) => {
  const explanation = explainMove({ fenBefore, move, before, after });
  return explanation && [explanation.kind, explainText(explanation, pt)];
};

// Posições de partidas de verdade, com as linhas do Stockfish.
describe('por que o lance foi ruim', () => {
  it('peça posta onde é capturada de graça', () => {
    expect(say('7r/n4Qp1/2k1p3/2Np3p/1p4P1/6P1/P2B2K1/1r4R1 b - - 1 37', 'b1d1', at(632, 'b1b2 g1c1 h8c8'), at(1343, 'g1d1 e6e5 f7a7 h5g4 a7b7 c6c5 b7b4 c5c6'))).toEqual([
      'enPrise',
      'Coloca a torre em d1, onde a torre de g1 captura de graça.',
    ]);
  });

  it('peça que já estava em perigo, com a partida ainda ganha', () => {
    expect(say('8/8/P7/4Q2P/2P3k1/8/6K1/2N1r3 w - - 2 76', 'e5c7', at(1717, 'e5e1 g4h5'), at(895, 'e1c1 c7d7 g4h4 d7d4 h4h5 d4e4 c1c3 e4h7'))).toEqual([
      'ignored',
      'O cavalo de c1 já estava em perigo e continua lá: a torre de e1 captura. A partida continua ganha, mas fica mais trabalhosa.',
    ]);
  });

  it('peça que deixou de ser protegida', () => {
    expect(say('3B2r1/6k1/8/p6p/P6p/3R4/1P4P1/5K1N w - - 5 60', 'd3a3', at(795, 'd8a5 g8a8 d3d5'), at(443, 'g8d8 h1f2 d8b8 f2d3 b8b4 f1g1 b4d4 a3c3'))).toEqual([
      'undefended',
      'A torre deixa de proteger o bispo de d8, e a torre de g8 captura.',
    ]);
  });

  it('garfo permitido', () => {
    expect(say('6r1/6p1/3k3r/pBn3p1/P4P1P/1pKb2N1/7R/8 b - - 0 41', 'd3c4', at(-679, 'g5f4 b5d3 c5d3'), at(-60, 'g3f5 d6c7 f5h6 g7h6'))).toEqual(['fork', 'Permite Cf5+: o cavalo ataca o rei e a torre ao mesmo tempo.']);
  });

  it('mate permitido e mate que passou', () => {
    expect(say('8/2p5/p7/P2Bbk2/7K/8/5r2/8 w - - 9 73', 'd5f3', at(-863, 'h4g3 f2f4'), mate(-1, 'f2h2'))).toEqual(['allowsMate1', 'Permite xeque-mate na hora, com Th2#.']);
    expect(say('6k1/5ppp/8/8/8/8/3Q1PPP/4R1K1 w - - 0 1', 'h2h3', mate(1, 'd2d8'), at(1060, 'h7h5 d2d8'))).toEqual(['missedMate1', 'Havia xeque-mate em um lance: Dd8#.']);
  });

  it('afogamento, peão que passa e promoção errada', () => {
    const fen = '8/k1P5/8/K7/8/8/8/8 w - - 0 1';
    expect(say(fen, 'c7c8q', mate(6, 'c7c8r a7b7'), { cp: 0 })?.[0]).toBe('stalemate');
    expect(say('8/p3k1P1/P6P/2r5/1p2pR2/4P2p/R7/4K3 b - - 3 76', 'c5e5', at(651, 'e7f7 f4f1'), at(1802, 'g7g8q h3h2 g8f7 e7d6 f4f6 e5e6 f7e6 d6c7'))?.[1]).toBe(
      'Não segura o peão de g7, que chega ao fim do tabuleiro e vira outra peça.',
    );
    expect(say('3k4/7p/p3n3/4Np2/5PP1/1P6/p6P/3K1bN1 b - - 1 44', 'a2a1b', at(-1004, 'a2a1q d1d2'), at(-519, 'e5f7 d8d7 f7g5 e6g5 d1e1 g5e4'))?.[0]).toBe('wrongPromotion');
  });

  it('material que dava para ganhar', () => {
    expect(say('7r/n4Qp1/2k1p3/2Np4/1p4Pp/6P1/P5K1/3rB1R1 w - - 0 39', 'f7f1', at(929, 'f7a7 d1d2 e1d2'), at(569, 'h4h3 g2h2 a7b5 f1f7 b5d4 f7b7 c6d6 b7b6'))).toEqual([
      'missedFree',
      'Dava para capturar o cavalo em a7 de graça, com Dxa7.',
    ]);
  });
});

describe('na dúvida, não inventa', () => {
  it('lance bom, melhor lance e xeque-mate não têm o que explicar', () => {
    const start = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
    expect(say(start, 'e2e4', at(30, 'd2d4'), at(28, 'e7e5'))).toBeNull();
    expect(say(start, 'd2d4', at(300, 'd2d4'), at(0, 'e7e5'))).toBeNull();
    expect(say('6k1/5ppp/8/8/8/8/3Q1PPP/4R1K1 w - - 0 1', 'e1e8', mate(1, 'd2d8'), { cp: MATE_CP, mate: 0 })).toBeNull();
  });

  it('troca de damas não vira "entrega a dama"', () => {
    const text = say('2kr1br1/pppq1p2/n1b1pn1p/8/3P1BP1/1PN2p2/PKPQ2P1/3R1BNR b - - 0 15', 'd7d4', at(-293, 'f3g2 f1g2'), at(-214, 'd2d4 d8d4 d1d4 f3g2 f1g2 c6g2 h1h4 f8c5'));
    expect(text?.[0]).not.toBe('badTrade');
  });

  it('sem nada concreto, diz o que mudou e a resposta a temer', () => {
    expect(say('rn1qkb1r/1ppbpppp/p4n2/6N1/3Pp3/8/PPP1QPPP/RNB1KB1R w KQkq - 1 6', 'b2b4', at(1, 'g5e4 f6e4'), at(-336, 'd7f5 b1c3 b8c6 d4d5 f6d5 c1b2'))).toEqual([
      'nowWorse',
      'A posição fica pior que a do outro lado. A resposta mais forte é Bf5.',
    ]);
  });
});

it('todas as frases existem nas duas línguas e não deixam buraco', () => {
  expect(Object.keys(messages.en)).toEqual(Object.keys(messages.pt));
  for (const [key, text] of Object.entries(messages.pt)) expect(text.match(/\{\w+\}/g) ?? []).toEqual(expect.arrayContaining(messages.en[key as keyof typeof messages.pt].match(/\{\w+\}/g) ?? []));
});
