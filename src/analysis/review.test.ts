import { describe, expect, it } from 'vitest';
import { buildPgn, parsePgn } from '../chess/pgn';
import { CLASSICS } from '../train/classics';
import { reviewGame, type GameReview, type MoveReview } from './review';
import { MATE_CP, type PositionEval } from './score';

// Avaliações tiradas do Stockfish do app (profundidade 12), do ponto de vista das brancas.
const mate = (n: number, best?: string): PositionEval => ({ cp: n > 0 ? MATE_CP - n * 10 : -MATE_CP - n * 10, mate: n, best });
const review = (fen: string, sans: string[], positions: PositionEval[]): GameReview =>
  reviewGame(parsePgn(buildPgn(sans, { FEN: fen })), { gameId: 'x', depth: 12, createdAt: 0, positions });
/** Um lance só. */
const judge = (fen: string, san: string, before: PositionEval, after: PositionEval): MoveReview => review(fen, [san], [before, after]).moves[0];

describe('brilhante', () => {
  // O caso que mais importa: b5 só expulsa o cavalo de c6. A torre de c1 já estava atacada.
  const kick = '2b1r3/prq3k1/2n2pp1/4pn1p/1PBpNb1P/B2P1N2/P3QPP1/R1R3K1 w - - 5 24';
  it('expulsar um cavalo nunca é brilhante, nem se o motor achar o melhor lance de longe', () => {
    for (const before of [
      { cp: 91, best: 'c4d5', secondCp: 60 },
      { cp: 91, best: 'b4b5', secondCp: 76 },
      { cp: 91, best: 'b4b5', secondCp: -400 },
      { cp: -300, best: 'b4b5', secondCp: -900 },
    ])
      for (const cp of [30, 91, 300]) expect(judge(kick, 'b5', before, { cp }).class).not.toBe('brilliant');
  });

  it.each([
    ['deixa o cavalo de graça com a partida ganha', '8/7p/p3k3/5b2/nP5P/1K6/8/4b3 b - - 3 67', 'Bg6', { cp: -760, best: 'e6d6', secondCp: -735 }, { cp: -730 }],
    ['deixa o bispo de graça', '8/8/p1p5/P1P5/4b3/4K3/8/3r2k1 b - - 33 114', 'Kf1', { cp: -820, best: 'e4f3', secondCp: -749 }, { cp: -820 }],
    ['deixa o bispo num final empatado', '8/8/4R3/1ppr4/1B6/7k/4K3/8 w - - 6 74', 'Kf3', { cp: 0, best: 'b4c5', secondCp: 3 }, { cp: 0 }],
    ['entrega a dama perto dos 50 lances', '8/8/5K2/8/8/2Q5/k7/8 w - - 93 150', 'Qa3+', { cp: 0, best: 'c3a3', secondCp: 0 }, { cp: 0 }],
    ['a dama nova que é tomada era só um peão', '8/3kP3/8/2PK4/8/8/8/8 w - - 0 1', 'e8=Q+', { cp: 600, best: 'e7e8q', secondCp: 0 }, { cp: 600 }],
    ['toma um peão com a partida já ganha', '6k1/5p1p/8/8/2p5/1p6/1P4PP/N1B2RK1 w - - 0 1', 'Nxb3', { cp: 939, best: 'a1b3', secondCp: 874 }, { cp: 957 }],
    ['rei que foge do xeque e deixa o cavalo', 'r3k2r/pppn1ppp/8/2Kp1b2/2B1Nq2/5Q1P/1PPP2P1/R1B3NR w kq - 1 14', 'Kb4', { cp: 57, best: 'c5b4', secondCp: -330 }, { cp: 170 }],
  ] as Array<[string, string, string, PositionEval, PositionEval]>)('não sai quando %s', (_, fen, san, before, after) => {
    expect(judge(fen, san, before, after).class).not.toBe('brilliant');
  });

  it('teoria vem antes: 6.Nxf7 do Fegatello está na tabela de aberturas', () => {
    const parsed = parsePgn('1. e4 e5 2. Nf3 Nc6 3. Bc4 Nf6 4. Ng5 d5 5. exd5 Nxd5 6. Nxf7');
    const positions: PositionEval[] = parsed.moves.map(() => ({ cp: 30 }));
    positions.push({ cp: 110 });
    positions[10] = { cp: 100, best: 'g5f7', secondCp: 0 };
    expect(reviewGame(parsed, { gameId: 'x', depth: 12, createdAt: 0, positions }).moves[10].class).toBe('book');
  });

  // Os clássicos que merecem o selo: lance, avaliação antes, segunda opção e avaliação depois.
  it.each([
    ['opera', '10.Nxb5', 335, 67, 344],
    ['opera', '16.Qb8+', 9980, 280, 9990],
    ['reti-tartakower', '9.Qd8+', 99, -194, 9980],
    ['rotlewi-rubinstein', '22...Rxc3', -617, -352, -523],
    ['rotlewi-rubinstein', '23...Rd2', -1048, 38, -1013],
    ['century', '11...Na4', -221, -20, -185],
    ['century', '17...Be6', -274, 107, -313],
    ['evergreen', '21.Qxd7+', 9960, -9970, 9970],
    ['short-timman', '34.Kg5', 1340, 244, 1065],
  ] as Array<[string, string, number, number, number]>)('%s %s é brilhante', (id, label, cp, second, after) => {
    const [, number, dots, san] = /^(\d+)(\.+)(.+)$/.exec(label)!;
    const ply = Number(number) * 2 - (dots === '.' ? 1 : 0);
    const parsed = parsePgn(CLASSICS.find((game) => game.id === id)!.moves);
    expect(parsed.moves[ply - 1].san).toBe(san);
    const { from, to } = parsed.moves[ply - 1];
    const positions: PositionEval[] = Array.from({ length: ply + 1 }, () => ({ cp: 0 }));
    // Em Réti o motor não viu o mate antes do lance: ele não era o preferido, mas a avaliação subiu.
    positions[ply - 1] = id === 'reti-tartakower' ? { cp, best: 'e4f6', secondCp: second } : { cp, best: from + to, secondCp: second };
    positions[ply] = { cp: after };
    expect(reviewGame(parsed, { gameId: id, depth: 12, createdAt: 0, positions }).moves[ply - 1].class).toBe('brilliant');
  });
});

describe('combinação', () => {
  // De partidas reais: a torre toma em e2 e pode ser tomada, mas a torre de g2 sai da coluna e a dama de f6 cai.
  const fen = '4r1k1/ppq2ppp/2p2Q2/8/2Ppr3/1P5P/3BN1Rb/R3K3 b - - 0 21';
  it('oferecer uma peça que estava a salvo, para ganhar em outra casa, é brilhante', () => {
    expect(judge(fen, 'Rxe2+', { cp: -721, best: 'e4e2', secondCp: -529 }, { cp: -809 }).class).toBe('brilliant');
    expect(judge(fen, 'Rxe2+', { cp: -721, best: 'e4e2', secondCp: -715 }, { cp: -809 }).class).toBe('best');
  });
  it('peça que já estava atacada não foi oferecida: o único bom lance é ótimo, não brilhante', () => {
    const attacked = 'r3r1k1/2p2ppp/1pn1p3/p1BpPb2/3P4/P7/1P3PPP/2R1NRK1 w - - 0 18';
    expect(judge(attacked, 'Bxb6', { cp: -100, best: 'c5b6', secondCp: -205 }, { cp: -142 }).class).toBe('great');
    expect(judge(attacked, 'Bxb6', { cp: -100, best: 'c5b6', secondCp: -130 }, { cp: -142 }).class).toBe('best');
  });
  it('troca simples de peças não é combinação', () => {
    expect(judge('3r2k1/5ppp/8/8/8/8/5PPP/3RR1K1 w - - 0 1', 'Rxd8+', { cp: 500, best: 'd1d8', secondCp: 0 }, { cp: 500 }).class).toBe('best');
  });
});

describe('promoção', () => {
  const fen = '8/k1P5/8/K7/8/8/8/8 w - - 0 1';
  it('virar dama e afogar não é o "melhor lance" de quem devia virar torre', () => {
    const wrong = judge(fen, 'c8=Q', mate(6, 'c7c8r'), { cp: 0 });
    expect(wrong.class).toBe('blunder');
    expect(wrong.bestSan).toBe('c8=R');
    expect(judge(fen, 'c8=R', { ...mate(6, 'c7c8r'), secondCp: 9 }, mate(5)).class).not.toBe('blunder');
  });
  it('virar bispo quando o certo era dama é erro', () => {
    expect(judge('8/2P5/k7/8/8/8/8/K7 w - - 0 1', 'c8=B+', { cp: 900, best: 'c7c8q' }, { cp: 0 }).class).toBe('blunder');
  });
});

describe('chance perdida', () => {
  it('deixar passar mate em 1 aparece, mesmo continuando ganho', () => {
    const missed = judge('6k1/5ppp/8/8/8/8/3Q1PPP/4R1K1 w - - 0 1', 'h3', mate(1, 'd2d8'), { cp: 1060 });
    expect(missed.class).toBe('miss');
    expect(judge('6k1/5ppp/8/8/8/8/3Q1PPP/4R1K1 w - - 0 1', 'Re8#', mate(1, 'd2d8'), { cp: MATE_CP, mate: 0 }).class).toBe('best');
  });
  it('mate mais longo no lugar de um curto não conta', () => {
    expect(judge('6k1/5ppp/8/8/8/8/3Q1PPP/4R1K1 w - - 0 1', 'h3', mate(2, 'd2d8'), mate(3)).class).toBe('excellent');
  });
  it('não aproveitar o erro do outro é chance perdida; entregar uma peça própria continua sendo erro', () => {
    const fen = 'r3k2r/ppp2ppp/8/3q4/8/8/PPP2PPP/3QR1K1 b kq - 0 1';
    const lost = review(fen, ['Kf8', 'h3'], [{ cp: 0, best: 'd5e6' }, { cp: 500, best: 'd1d5', pv: ['d1d5'] }, { cp: 20, best: 'd5d1', pv: ['a8d8'] }]);
    expect(lost.moves.map((move) => move.class)).toEqual(['blunder', 'miss']);
    const gave = review(fen, ['Kf8', 'Re5'], [{ cp: 0, best: 'd5e6' }, { cp: 500, best: 'd1d5', pv: ['d1d5'] }, { cp: 0, best: 'd5e5', pv: ['d5e5', 'h2h3', 'a7a6'] }]);
    expect(gave.moves[1].class).toBe('blunder');
  });
});

describe('ótimo lance', () => {
  const only = (best: string): PositionEval => ({ cp: 0, best, secondCp: -453 });
  it('não sai para saída de xeque nem para peça atacada que só fugiu', () => {
    expect(judge('4k3/8/8/8/8/8/4r3/R3K3 w - - 0 1', 'Kxe2', only('e1e2'), { cp: 0 }).class).toBe('best');
    expect(judge('4k3/8/8/3p4/4N3/8/5PPP/R3K3 w - - 0 1', 'Nc3', only('e4c3'), { cp: 0 }).class).toBe('best');
    expect(judge('4k3/8/8/8/4N3/8/5PPP/R3K3 w - - 0 1', 'Nc3', only('e4c3'), { cp: 0 }).class).toBe('great');
  });
  it('não sai de novo quando a posição se repete', () => {
    const quiet = { cp: 0, best: 'g8h8' };
    const back = { cp: 0, best: 'h8g8' };
    const { moves } = review('6k1/5pp1/8/8/8/3B4/5PPP/6K1 w - - 0 1', ['Bh7+', 'Kh8', 'Bd3', 'Kg8', 'Bh7+'], [only('d3h7'), quiet, only('h7d3'), back, only('d3h7'), quiet]);
    expect(moves[4].class).toBe('best');
  });
});

describe('fim por repetição', () => {
  const fen = '6k1/5ppp/8/8/8/8/5PPP/3Q2K1 w - - 0 1';
  const sans = ['Qd2', 'Kf8', 'Qd1', 'Kg8', 'Qd2', 'Kf8', 'Qd1', 'Kg8'];
  const won: PositionEval = { cp: 1000, best: 'd1d8' };
  it('a última posição vale empate: quem deixou repetir perdeu a vantagem', () => {
    const { positions, moves } = review(fen, sans, [...sans.map(() => won), mate(1, 'd1d8')]);
    expect(positions.at(-1)).toEqual({ cp: 0 });
    expect(moves.at(-1)!.loss).toBe(0);
  });
  it('se a partida seguiu depois da repetição, nada muda', () => {
    const longer = [...sans, 'Qd8#'];
    expect(review(fen, longer, [...sans.map(() => won), mate(1, 'd1d8'), { cp: MATE_CP, mate: 0 }]).positions[8].mate).toBe(1);
  });
});

it('quem não jogou nenhum lance não tem precisão', () => {
  const one = review('4k3/8/8/8/8/8/4P3/4K3 w - - 0 1', ['e4'], [{ cp: 20 }, { cp: 20 }]);
  expect(one.w.accuracy).toBeGreaterThan(99);
  expect(one.b.accuracy).toBeNull();
});
