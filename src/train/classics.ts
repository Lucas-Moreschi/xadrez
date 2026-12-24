import type { Text } from '../i18n';

/** Partida clássica para o treino "adivinhe o lance": você joga no lugar do vencedor. */
export interface Classic {
  id: string;
  white: string;
  black: string;
  place: string;
  year: number;
  /** de que lado você joga */
  hero: 'w' | 'b';
  /** a partir de que lance (número do lance, não meio-lance) você começa a adivinhar */
  from: number;
  about: Text;
  moves: string;
}

// De Rotlewi x Rubinstein em diante, os lances foram conferidos no banco de mestres do Lichess ou, antes de 1952, na Wikipédia.
export const CLASSICS: Classic[] = [
  {
    id: 'opera',
    white: 'Paul Morphy',
    black: 'Duque de Brunswick e Conde Isouard',
    place: 'Paris',
    year: 1858,
    hero: 'w',
    from: 4,
    about: { pt: 'A Partida da Ópera: desenvolvimento rápido contra peças presas em casa.', en: 'The Opera Game: fast development against pieces stuck at home.' },
    moves: 'e4 e5 Nf3 d6 d4 Bg4 dxe5 Bxf3 Qxf3 dxe5 Bc4 Nf6 Qb3 Qe7 Nc3 c6 Bg5 b5 Nxb5 cxb5 Bxb5+ Nbd7 O-O-O Rd8 Rxd7 Rxd7 Rd1 Qe6 Bxd7+ Nxd7 Qb8+ Nxb8 Rd8#',
  },
  {
    id: 'reti-tartakower',
    white: 'Richard Réti',
    black: 'Savielly Tartakower',
    place: 'Viena',
    year: 1910,
    hero: 'w',
    from: 5,
    about: { pt: 'Onze lances e um sacrifício de dama que termina em xeque duplo.', en: 'Eleven moves and a queen sacrifice that ends in a double check.' },
    moves: 'e4 c6 d4 d5 Nc3 dxe4 Nxe4 Nf6 Qd3 e5 dxe5 Qa5+ Bd2 Qxe5 O-O-O Nxe4 Qd8+ Kxd8 Bg5+ Kc7 Bd8#',
  },
  {
    id: 'immortal',
    white: 'Adolf Anderssen',
    black: 'Lionel Kieseritzky',
    place: 'Londres',
    year: 1851,
    hero: 'w',
    from: 7,
    about: { pt: 'A Imortal: as brancas entregam as duas torres e a dama e dão mate com três peças menores.', en: 'The Immortal Game: White gives up both rooks and the queen and mates with three minor pieces.' },
    moves: 'e4 e5 f4 exf4 Bc4 Qh4+ Kf1 b5 Bxb5 Nf6 Nf3 Qh6 d3 Nh5 Nh4 Qg5 Nf5 c6 g4 Nf6 Rg1 cxb5 h4 Qg6 h5 Qg5 Qf3 Ng8 Bxf4 Qf6 Nc3 Bc5 Nd5 Qxb2 Bd6 Bxg1 e5 Qxa1+ Ke2 Na6 Nxg7+ Kd8 Qf6+ Nxf6 Be7#',
  },
  {
    id: 'evergreen',
    white: 'Adolf Anderssen',
    black: 'Jean Dufresne',
    place: 'Berlim',
    year: 1852,
    hero: 'w',
    from: 8,
    about: { pt: 'A Sempre-Viva: um Gambito Evans que termina numa das combinações mais famosas da história.', en: 'The Evergreen Game: an Evans Gambit that ends in one of the most famous combinations ever played.' },
    moves: 'e4 e5 Nf3 Nc6 Bc4 Bc5 b4 Bxb4 c3 Ba5 d4 exd4 O-O d3 Qb3 Qf6 e5 Qg6 Re1 Nge7 Ba3 b5 Qxb5 Rb8 Qa4 Bb6 Nbd2 Bb7 Ne4 Qf5 Bxd3 Qh5 Nf6+ gxf6 exf6 Rg8 Rad1 Qxf3 Rxe7+ Nxe7 Qxd7+ Kxd7 Bf5+ Ke8 Bd7+ Kf8 Bxe7#',
  },
  {
    id: 'steinitz-bardeleben',
    white: 'Wilhelm Steinitz',
    black: 'Curt von Bardeleben',
    place: 'Hastings',
    year: 1895,
    hero: 'w',
    from: 9,
    about: { pt: 'O rei preto fica no centro e uma torre o persegue pela sétima fileira sem poder ser capturada.', en: 'Black’s king stays in the centre and a rook hounds it along the seventh rank without ever being capturable.' },
    moves: 'e4 e5 Nf3 Nc6 Bc4 Bc5 c3 Nf6 d4 exd4 cxd4 Bb4+ Nc3 d5 exd5 Nxd5 O-O Be6 Bg5 Be7 Bxd5 Bxd5 Nxd5 Qxd5 Bxe7 Nxe7 Re1 f6 Qe2 Qd7 Rac1 c6 d5 cxd5 Nd4 Kf7 Ne6 Rhc8 Qg4 g6 Ng5+ Ke8 Rxe7+ Kf8 Rf7+ Kg8 Rg7+ Kh8 Rxh7+',
  },
  {
    id: 'lasker-bauer',
    white: 'Emanuel Lasker',
    black: 'Johann Bauer',
    place: 'Amsterdã',
    year: 1889,
    hero: 'w',
    from: 9,
    about: { pt: 'O primeiro sacrifício dos dois bispos: h7 e g7 caem e o rei fica sem abrigo.', en: 'The first double bishop sacrifice: h7 and g7 fall and the king is left without shelter.' },
    moves: 'f4 d5 e3 Nf6 b3 e6 Bb2 Be7 Bd3 b6 Nf3 Bb7 Nc3 Nbd7 O-O O-O Ne2 c5 Ng3 Qc7 Ne5 Nxe5 Bxe5 Qc6 Qe2 a6 Nh5 Nxh5 Bxh7+ Kxh7 Qxh5+ Kg8 Bxg7 Kxg7 Qg4+ Kh7 Rf3 e5 Rh3+ Qh6 Rxh6+ Kxh6 Qd7 Bf6 Qxb7 Kg7 Rf1 Rab8 Qd7 Rfd8 Qg4+ Kf8 fxe5 Bg7 e6 Rb7 Qg6 f6 Rxf6+ Bxf6 Qxf6+ Ke8 Qh8+ Ke7 Qg7+',
  },
  {
    id: 'century',
    white: 'Donald Byrne',
    black: 'Bobby Fischer',
    place: 'Nova York',
    year: 1956,
    hero: 'b',
    from: 11,
    about: { pt: 'A Partida do Século: aos 13 anos, Fischer entrega a dama e ganha com as peças menores.', en: 'The Game of the Century: aged 13, Fischer gives up his queen and wins with the minor pieces.' },
    moves: 'Nf3 Nf6 c4 g6 Nc3 Bg7 d4 O-O Bf4 d5 Qb3 dxc4 Qxc4 c6 e4 Nbd7 Rd1 Nb6 Qc5 Bg4 Bg5 Na4 Qa3 Nxc3 bxc3 Nxe4 Bxe7 Qb6 Bc4 Nxc3 Bc5 Rfe8+ Kf1 Be6 Bxb6 Bxc4+ Kg1 Ne2+ Kf1 Nxd4+ Kg1 Ne2+ Kf1 Nc3+ Kg1 axb6 Qb4 Ra4 Qxb6 Nxd1 h3 Rxa2 Kh2 Nxf2 Re1 Rxe1 Qd8+ Bf8 Nxe1 Bd5 Nf3 Ne4 Qb8 b5 h4 h5 Ne5 Kg7 Kg1 Bc5+ Kf1 Ng3+ Ke1 Bb4+ Kd1 Bb3+ Kc1 Ne2+ Kb1 Nc3+ Kc1 Rc2#',
  },
  {
    id: 'rotlewi-rubinstein',
    white: 'Georg Rotlewi',
    black: 'Akiba Rubinstein',
    place: 'Lodz',
    year: 1907,
    hero: 'b',
    from: 14,
    about: { pt: 'Quase todas as peças pretas ficam em tomada ao mesmo tempo, e capturar qualquer uma delas perde a partida.', en: 'Almost every black piece is left hanging at once, and taking any of them loses the game.' },
    moves: 'd4 d5 Nf3 e6 e3 c5 c4 Nc6 Nc3 Nf6 dxc5 Bxc5 a3 a6 b4 Bd6 Bb2 O-O Qd2 Qe7 Bd3 dxc4 Bxc4 b5 Bd3 Rd8 Qe2 Bb7 O-O Ne5 Nxe5 Bxe5 f4 Bc7 e4 Rac8 e5 Bb6+ Kh1 Ng4 Be4 Qh4 g3 Rxc3 gxh4 Rd2 Qxd2 Bxe4+ Qg2 Rh3',
  },
  {
    id: 'levitsky-marshall',
    white: 'Stepan Levitsky',
    black: 'Frank Marshall',
    place: 'Breslávia',
    year: 1912,
    hero: 'b',
    from: 11,
    about: { pt: 'Termina com a dama preta entregue numa casa onde três peças brancas podem capturá-la. Nenhuma captura salva.', en: 'It ends with the black queen offered on a square where three white units can take her. No capture helps.' },
    moves: 'd4 e6 e4 d5 Nc3 c5 Nf3 Nc6 exd5 exd5 Be2 Nf6 O-O Be7 Bg5 O-O dxc5 Be6 Nd4 Bxc5 Nxe6 fxe6 Bg4 Qd6 Bh3 Rae8 Qd2 Bb4 Bxf6 Rxf6 Rad1 Qc5 Qe2 Bxc3 bxc3 Qxc3 Rxd5 Nd4 Qh5 Ref8 Re5 Rh6 Qg5 Rxh3 Rc5 Qg3',
  },
  {
    id: 'fischer-spassky',
    white: 'Bobby Fischer',
    black: 'Boris Spassky',
    place: 'Reykjavik',
    year: 1972,
    hero: 'w',
    from: 14,
    about: { pt: 'Sexta partida do match pelo título: Fischer pressiona os peões do centro e depois quebra a defesa na coluna f.', en: 'Game six of the title match: Fischer squeezes the centre pawns and then breaks the defence on the f-file.' },
    moves: 'c4 e6 Nf3 d5 d4 Nf6 Nc3 Be7 Bg5 O-O e3 h6 Bh4 b6 cxd5 Nxd5 Bxe7 Qxe7 Nxd5 exd5 Rc1 Be6 Qa4 c5 Qa3 Rc8 Bb5 a6 dxc5 bxc5 O-O Ra7 Be2 Nd7 Nd4 Qf8 Nxe6 fxe6 e4 d4 f4 Qe7 e5 Rb8 Bc4 Kh8 Qh3 Nf8 b3 a5 f5 exf5 Rxf5 Nh7 Rcf1 Qd8 Qg3 Re7 h4 Rbb7 e6 Rbc7 Qe5 Qe8 a4 Qd8 R1f2 Qe8 R2f3 Qd8 Bd3 Qe8 Qe4 Nf6 Rxf6 gxf6 Rxf6 Kg8 Bc4 Kh8 Qf4',
  },
  {
    id: 'karpov-kasparov',
    white: 'Anatoly Karpov',
    black: 'Garry Kasparov',
    place: 'Moscou',
    year: 1985,
    hero: 'b',
    from: 11,
    about: { pt: 'Décima sexta partida do match pelo título: um cavalo preto em d3 paralisa quase todas as peças brancas.', en: 'Game sixteen of the title match: a black knight on d3 paralyses almost every white piece.' },
    moves: 'e4 c5 Nf3 e6 d4 cxd4 Nxd4 Nc6 Nb5 d6 c4 Nf6 N1c3 a6 Na3 d5 cxd5 exd5 exd5 Nb4 Be2 Bc5 O-O O-O Bf3 Bf5 Bg5 Re8 Qd2 b5 Rad1 Nd3 Nab1 h6 Bh4 b4 Na4 Bd6 Bg3 Rc8 b3 g5 Bxd6 Qxd6 g3 Nd7 Bg2 Qf6 a3 a5 axb4 axb4 Qa2 Bg6 d6 g4 Qd2 Kg7 f3 Qxd6 fxg4 Qd4+ Kh1 Nf6 Rf4 Ne4 Qxd3 Nf2+ Rxf2 Bxd3 Rfd2 Qe3 Rxd3 Rc1 Nb2 Qf2 Nd2 Rxd1+ Nxd1 Re1+',
  },
  {
    id: 'short-timman',
    white: 'Nigel Short',
    black: 'Jan Timman',
    place: 'Tilburg',
    year: 1991,
    hero: 'w',
    from: 12,
    about: { pt: 'Com as peças pretas amarradas, o rei branco atravessa o tabuleiro a pé para ajudar no mate.', en: 'With the black pieces tied up, the white king walks across the board to help deliver mate.' },
    moves: 'e4 Nf6 e5 Nd5 d4 d6 Nf3 g6 Bc4 Nb6 Bb3 Bg7 Qe2 Nc6 O-O O-O h3 a5 a4 dxe5 dxe5 Nd4 Nxd4 Qxd4 Re1 e6 Nd2 Nd5 Nf3 Qc5 Qe4 Qb4 Bc4 Nb6 b3 Nxc4 bxc4 Re8 Rd1 Qc5 Qh4 b6 Be3 Qc6 Bh6 Bh8 Rd8 Bb7 Rad1 Bg7 R8d7 Rf8 Bxg7 Kxg7 R1d4 Rae8 Qf6+ Kg8 h4 h5 Kh2 Rc8 Kg3 Rce8 Kf4 Bc8 Kg5',
  },
  {
    id: 'deep-blue-kasparov',
    white: 'Deep Blue',
    black: 'Garry Kasparov',
    place: 'Nova York',
    year: 1997,
    hero: 'w',
    from: 8,
    about: { pt: 'A partida que decidiu o match entre homem e máquina: um cavalo sacrificado em e6 prende o rei preto no centro.', en: 'The game that decided the match between man and machine: a knight sacrificed on e6 traps the black king in the centre.' },
    moves: 'e4 c6 d4 d5 Nc3 dxe4 Nxe4 Nd7 Ng5 Ngf6 Bd3 e6 N1f3 h6 Nxe6 Qe7 O-O fxe6 Bg6+ Kd8 Bf4 b5 a4 Bb7 Re1 Nd5 Bg3 Kc8 axb5 cxb5 Qd3 Bc6 Bf5 exf5 Rxe7 Bxe7 c4',
  },
  {
    id: 'kasparov-topalov',
    white: 'Garry Kasparov',
    black: 'Veselin Topalov',
    place: 'Wijk aan Zee',
    year: 1999,
    hero: 'w',
    from: 19,
    about: { pt: 'Uma torre entregue em d4 arrasta o rei preto por todo o tabuleiro, até a primeira fileira das brancas.', en: 'A rook given up on d4 drags the black king across the whole board, all the way to White’s first rank.' },
    moves: 'e4 d6 d4 Nf6 Nc3 g6 Be3 Bg7 Qd2 c6 f3 b5 Nge2 Nbd7 Bh6 Bxh6 Qxh6 Bb7 a3 e5 O-O-O Qe7 Kb1 a6 Nc1 O-O-O Nb3 exd4 Rxd4 c5 Rd1 Nb6 g3 Kb8 Na5 Ba8 Bh3 d5 Qf4+ Ka7 Rhe1 d4 Nd5 Nbxd5 exd5 Qd6 Rxd4 cxd4 Re7+ Kb6 Qxd4+ Kxa5 b4+ Ka4 Qc3 Qxd5 Ra7 Bb7 Rxb7 Qc4 Qxf6 Kxa3 Qxa6+ Kxb4 c3+ Kxc3 Qa1+ Kd2 Qb2+ Kd1 Bf1 Rd2 Rd7 Rxd7 Bxc4 bxc4 Qxh8 Rd3 Qa8 c3 Qa4+ Ke1 f4 f5 Kc1 Rd2 Qa7',
  },
];
