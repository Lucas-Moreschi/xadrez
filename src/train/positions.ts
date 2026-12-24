import type { Text } from '../i18n';

/** Uma posição para jogar contra o motor na força máxima. Quem treina é sempre o lado que está na vez. */
export interface TrainingPosition {
  id: string;
  /** "convert": transformar a vantagem em vitória. "hold": seguir o plano sem ficar pior. */
  goal: 'convert' | 'hold';
  name: Text;
  text: Text;
  fen: string;
  maxMoves: number;
  /** a ideia da posição, mostrada depois de conseguir */
  idea: Text;
}

// As posições de abertura saem de sequências reais de lances; as de técnica foram montadas para isolar uma vantagem só.
// `node tools/check-positions.mjs` confere todas com o Stockfish: as de "convert" estão ganhas, as de "hold" estão equilibradas.
export const POSITIONS: TrainingPosition[] = [
  {
    id: 'queen-for-knight',
    goal: 'convert',
    name: { pt: 'Dama por cavalo', en: 'Queen for a knight' },
    text: { pt: 'Você tem a dama e o adversário já não pode rocar. Desenvolva com calma e transforme isso em vitória.', en: 'You have the queen and the opponent can no longer castle. Develop calmly and turn it into a win.' },
    fen: 'rnbk3r/ppppbppp/5n2/8/8/8/PPPPQPPP/RNB1KB1R w KQ - 0 7',
    maxMoves: 30,
    idea: { pt: 'Com material de sobra não é preciso atacar correndo: complete o desenvolvimento, abra linhas para a dama e troque peças quando puder.', en: 'With plenty of extra material there is no rush to attack: finish developing, open lines for the queen and trade pieces when you can.' },
  },
  {
    id: 'knight-up',
    goal: 'convert',
    name: { pt: 'Um cavalo a mais', en: 'A knight up' },
    text: { pt: 'Um cavalo a mais, sem damas. Aproveite antes que as pretas se organizem.', en: 'A knight up, no queens. Make it count before Black gets organised.' },
    fen: 'r4rk1/pp3ppp/2p2n2/4p3/4P3/2N2N2/PPP2PPP/R4RK1 w - - 0 1',
    maxMoves: 30,
    idea: { pt: 'Quem tem peça a mais troca peças, não peões. A cada troca, a peça extra pesa mais.', en: 'With an extra piece, trade pieces, not pawns. Each trade makes the extra piece count for more.' },
  },
  {
    id: 'noahs-ark',
    goal: 'convert',
    name: { pt: 'Peça por dois peões', en: 'Piece for two pawns' },
    text: { pt: 'As brancas perderam o bispo e ficaram com dois peões por ele. Você joga de pretas: termine o desenvolvimento e faça a peça valer.', en: 'White lost the bishop and got two pawns for it. You are Black: finish developing and make the piece count.' },
    fen: 'r2qkbnr/3b1ppp/p2p4/8/2Q1P3/8/PPP2PPP/RNB1K2R b KQkq - 0 13',
    maxMoves: 30,
    idea: { pt: 'Primeiro o rei em segurança, depois as peças ativas. Os peões só compensam a peça no final, então jogue no meio-jogo.', en: 'King safety first, then active pieces. The pawns only make up for the piece in the endgame, so play in the middlegame.' },
  },
  {
    id: 'elephant',
    goal: 'convert',
    name: { pt: 'Peça a mais sem damas', en: 'Extra piece, no queens' },
    text: { pt: 'A armadilha funcionou: você, de pretas, tem uma peça por um peão. Seu cavalo está atacado.', en: 'The trap worked: as Black you have a piece for a pawn. Your knight is attacked.' },
    fen: 'r1bk3r/pppn1ppp/8/3n4/3PP3/8/PP1K1PPP/R4BNR b - - 0 10',
    maxMoves: 30,
    idea: { pt: 'Salve o cavalo, traga as torres para as colunas do centro e ataque o rei branco, que também ficou exposto.', en: 'Save the knight, bring the rooks to the central files and go after the white king, which is exposed too.' },
  },
  {
    id: 'king-in-centre',
    goal: 'convert',
    name: { pt: 'Rei preso no centro', en: 'King stuck in the centre' },
    text: { pt: 'As pretas atacaram o seu bispo, mas o rei delas ainda está no centro. Só um lance mantém toda a vantagem.', en: 'Black has attacked your bishop, but the black king is still in the centre. Only one move keeps the whole advantage.' },
    fen: 'rn2kb1r/p3qppp/2p2n2/1p2p1B1/2B1P3/1QN5/PPP2PPP/R3K2R w KQkq - 0 10',
    maxMoves: 25,
    idea: { pt: 'Sacrificar em [Nxb5] abre as linhas enquanto o rei preto não roca. Vantagem de desenvolvimento acaba logo: use já.', en: 'The sacrifice [Nxb5] opens lines while the black king has not castled. A lead in development does not last: use it at once.' },
  },
  {
    id: 'exchange-up',
    goal: 'convert',
    name: { pt: 'Torre contra cavalo', en: 'Rook against knight' },
    text: { pt: 'Você tem duas torres contra torre e cavalo. Abra caminho para elas.', en: 'You have two rooks against rook and knight. Open the way for them.' },
    fen: 'r5k1/1pp2ppp/p1np4/4p3/4P3/2PP2P1/PP3P1P/R3R1K1 w - - 0 1',
    maxMoves: 35,
    idea: { pt: 'Torres precisam de colunas abertas. Troque peões para abrir uma, tire do cavalo as casas de apoio e, se der, troque uma torre.', en: 'Rooks need open files. Trade pawns to open one, take supported squares away from the knight and, if you can, trade a pair of rooks.' },
  },
  {
    id: 'connected-passers',
    goal: 'convert',
    name: { pt: 'Peões passados ligados', en: 'Connected passed pawns' },
    text: { pt: 'Final de torres com dois peões passados lado a lado. Leve um deles até o fim.', en: 'Rook endgame with two passed pawns side by side. Take one of them all the way.' },
    fen: '6k1/1r3ppp/8/8/1P6/P7/1R3PPP/6K1 w - - 0 1',
    maxMoves: 35,
    idea: { pt: 'Um peão protege o outro: avance os dois juntos, com o rei por perto e a torre atrás deles.', en: 'Each pawn protects the other: push them together, with the king nearby and the rook behind them.' },
  },
  {
    id: 'outside-passer',
    goal: 'convert',
    name: { pt: 'Peão passado distante', en: 'Outside passed pawn' },
    text: { pt: 'Final de reis e peões com um peão passado longe dos outros. Use esse peão para tirar o rei preto do lugar.', en: 'King and pawn endgame with a passed pawn far from the rest. Use it to drag the black king away.' },
    fen: '8/5pk1/6p1/7p/P6P/6P1/5PK1/8 w - - 0 1',
    maxMoves: 35,
    idea: { pt: 'O rei preto precisa ir atrás do peão da coluna a. Enquanto ele vai, o seu rei ataca os peões do outro lado.', en: 'The black king has to chase the a-pawn. While it does, your king attacks the pawns on the other side.' },
  },
  {
    id: 'isolated-pawn-attack',
    goal: 'hold',
    name: { pt: 'Com o peão isolado', en: 'With the isolated pawn' },
    text: { pt: 'O seu peão de d4 está isolado, mas dá espaço e casas para as peças. Jogue ativo e evite trocas.', en: 'Your d4 pawn is isolated, but it gives you space and squares for the pieces. Play actively and avoid trades.' },
    fen: 'r1bq1rk1/pp3ppp/2n1pb2/3n4/3P4/2NB1N2/PP3PPP/R1BQR1K1 w - - 6 11',
    maxMoves: 12,
    idea: { pt: 'O peão isolado pede peças no tabuleiro: casa e5 para o cavalo, bispo e dama apontados para h7 e o avanço d5 na hora certa.', en: 'The isolated pawn wants pieces on the board: e5 for the knight, bishop and queen aimed at h7, and the d5 push at the right moment.' },
  },
  {
    id: 'isolated-pawn-block',
    goal: 'hold',
    name: { pt: 'Contra o peão isolado', en: 'Against the isolated pawn' },
    text: { pt: 'Agora você joga de pretas contra o peão isolado de d4. Bloqueie a casa d5 e troque peças menores.', en: 'Now you are Black against the isolated d4 pawn. Block the d5 square and trade minor pieces.' },
    fen: 'r1bq1rk1/pp3ppp/2n1pb2/3n4/3PB3/2N2N2/PP3PPP/R1BQR1K1 b - - 7 11',
    maxMoves: 12,
    idea: { pt: 'Com d5 bloqueado o peão não anda. Cada peça menor trocada tira força do ataque e deixa o peão mais fraco.', en: 'With d5 blocked the pawn cannot move. Every minor piece traded weakens the attack and leaves the pawn weaker.' },
  },
  {
    id: 'minority-attack',
    goal: 'hold',
    name: { pt: 'Ataque da minoria', en: 'Minority attack' },
    text: { pt: 'Estrutura do Gambito da Dama com a troca em d5. O plano clássico é avançar o peão b para enfraquecer c6.', en: 'Queen’s Gambit structure after the exchange on d5. The classic plan is to push the b-pawn to weaken c6.' },
    fen: 'r1bqrnk1/pp2bppp/2p2n2/3p2B1/3P4/2NBPN2/PPQ2PPP/R4RK1 w - - 0 11',
    maxMoves: 12,
    idea: { pt: 'Torre em b1, peão a b4 e b5. Quando as pretas trocam ou deixam trocar em c6, sobra um peão fraco para atacar.', en: 'Rook to b1, pawn to b4 and b5. Once pawns are exchanged on c6, a weak pawn is left to attack.' },
  },
  {
    id: 'pawn-chain',
    goal: 'hold',
    name: { pt: 'Atacar a cadeia de peões', en: 'Attack the pawn chain' },
    text: { pt: 'Francesa, variante do avanço, de pretas. As brancas têm espaço; pressione a base da cadeia, em d4.', en: 'French Advance, as Black. White has space; put pressure on the base of the chain, on d4.' },
    fen: 'r1b1kbnr/pp3ppp/1qn1p3/2ppP3/3P4/P1P2N2/1P3PPP/RNBQKB1R b KQkq - 0 6',
    maxMoves: 12,
    idea: { pt: 'Cadeia de peões se ataca pela base. Dama em b6, cavalo em c6 e o outro cavalo indo a f5 caem todos sobre d4. Se fechar com c4, o alvo passa a ser b3.', en: 'Attack a pawn chain at its base. Queen on b6, knight on c6 and the other knight heading for f5 all bear down on d4. If you close with c4, the target becomes b3.' },
  },
  {
    id: 'opposite-wings',
    goal: 'hold',
    name: { pt: 'Cada um ataca de um lado', en: 'Attacks on opposite wings' },
    text: { pt: 'Índia do Rei, de pretas. As brancas avançam na ala da dama; o seu jogo está contra o rei branco.', en: 'King’s Indian, as Black. White pushes on the queenside; your play is against the white king.' },
    fen: 'r1bq1rk1/ppp1n1bp/3p1np1/2PPp3/4Pp2/2NN1P2/PP1BB1PP/R2Q1RK1 b - - 0 13',
    maxMoves: 12,
    idea: { pt: 'Com o centro fechado os peões da ala do rei podem correr: g5, h5 e g4. Só pare para defender o que for urgente.', en: 'With the centre closed the kingside pawns can run: g5, h5 and g4. Only stop to defend what is urgent.' },
  },
  {
    id: 'space',
    goal: 'hold',
    name: { pt: 'Vantagem de espaço', en: 'Space advantage' },
    text: { pt: 'Os peões em c4 e e4 apertam as pretas. Mantenha o aperto e não deixe elas se soltarem com b5 ou d5.', en: 'The pawns on c4 and e4 squeeze Black. Keep the squeeze and do not let Black break free with b5 or d5.' },
    fen: 'r2q1rk1/pp1bppbp/2np1np1/8/2PNP3/2N1B3/PP2BPPP/R2Q1RK1 w - - 2 10',
    maxMoves: 12,
    idea: { pt: 'Quem tem mais espaço evita trocas, porque o adversário apertado precisa delas. Controle b5 e d5 e melhore as peças com calma.', en: 'The side with more space avoids trades, because the cramped side needs them. Control b5 and d5 and improve your pieces calmly.' },
  },
  {
    id: 'healthy-majority',
    goal: 'hold',
    name: { pt: 'Maioria de peões saudável', en: 'Healthy pawn majority' },
    text: { pt: 'Espanhola das trocas, sem damas. Você tem quatro peões contra três na ala do rei; as pretas têm o par de bispos.', en: 'Exchange Ruy Lopez, no queens. You have four pawns against three on the kingside; Black has the bishop pair.' },
    fen: 'r3kbnr/1pp3pp/p3bp2/2p5/4P3/1N3P2/PPP3PP/RNBR2K1 w kq - 1 11',
    maxMoves: 12,
    idea: { pt: 'A sua maioria pode criar um peão passado; a das pretas, com peões dobrados, dificilmente consegue. Desenvolva, troque peças e só depois avance.', en: 'Your majority can make a passed pawn; Black’s, with doubled pawns, hardly can. Develop, trade pieces and only then push.' },
  },
  {
    id: 'good-knight',
    goal: 'hold',
    name: { pt: 'Cavalo bom, bispo ruim', en: 'Good knight, bad bishop' },
    text: { pt: 'O seu cavalo está firme em d4, na frente do peão isolado. Melhore o rei e a torre sem pressa.', en: 'Your knight stands firm on d4, in front of the isolated pawn. Improve the king and the rook without hurry.' },
    fen: '3r2k1/pp1b1ppp/8/3p4/3N4/4P3/PP3PPP/3R2K1 w - - 0 1',
    maxMoves: 12,
    idea: { pt: 'O bispo está preso pelo próprio peão de d5. O cavalo não pode ser expulso de d4, então o tempo joga a seu favor.', en: 'The bishop is hemmed in by its own d5 pawn. The knight cannot be driven from d4, so time is on your side.' },
  },
];
