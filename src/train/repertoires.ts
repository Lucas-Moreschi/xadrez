import type { Text } from '../i18n';

export interface RepertoireLine {
  name: Text;
  /** lances em SAN, da posição inicial */
  moves: string;
  /** a ideia da linha, mostrada ao terminar */
  idea: Text;
}

export interface Repertoire {
  id: string;
  side: 'w' | 'b';
  /** faixa de nível do curso para a qual foi pensado */
  levels: [number, number];
  style: 'simple' | 'solid' | 'attack';
  name: Text;
  about: Text;
  lines: RepertoireLine[];
}

/** Repertórios prontos, por nível e estilo. Cada linha vai até onde um jogador desse nível precisa saber de cor. */
export const REPERTOIRES: Repertoire[] = [
  {
    id: 'w-italian',
    side: 'w',
    levels: [0, 2],
    style: 'simple',
    name: { pt: 'Brancas: Italiana tranquila', en: 'White: the quiet Italian' },
    about: {
      pt: '1.e4 com desenvolvimento natural e roque rápido. Poucas linhas para decorar, planos que se repetem.',
      en: '1.e4 with natural development and quick castling. Few lines to memorise, plans that repeat.',
    },
    lines: [
      {
        name: { pt: 'Giuoco Pianissimo', en: 'Giuoco Pianissimo' },
        moves: 'e4 e5 Nf3 Nc6 Bc4 Bc5 c3 Nf6 d3 d6 O-O O-O Re1 a6 Bb3 Ba7 Nbd2',
        idea: { pt: 'c3 e d3 seguram o centro; o cavalo vai de d2 a f1 e g3, e só então vem d4.', en: 'c3 and d3 hold the centre; the knight goes d2–f1–g3, and only then comes d4.' },
      },
      {
        name: { pt: 'Contra os Dois Cavalos', en: 'Against the Two Knights' },
        moves: 'e4 e5 Nf3 Nc6 Bc4 Nf6 d3 Bc5 c3 d6 O-O O-O Re1 a6 Bb3',
        idea: { pt: 'Com d3 você evita as complicações de Ng5 e cai na mesma estrutura da linha principal.', en: 'With d3 you sidestep the Ng5 complications and reach the same structure as the main line.' },
      },
      {
        name: { pt: 'Contra a Siciliana: Alapin', en: 'Against the Sicilian: Alapin' },
        moves: 'e4 c5 c3 Nf6 e5 Nd5 d4 cxd4 Nf3 Nc6 cxd4 d6 Bc4 Nb6 Bb5',
        idea: { pt: 'c3 prepara d4 e um centro de peões, sem entrar na teoria da Siciliana aberta.', en: 'c3 prepares d4 and a pawn centre without entering Open Sicilian theory.' },
      },
      {
        name: { pt: 'Alapin com 2...d5', en: 'Alapin with 2...d5' },
        moves: 'e4 c5 c3 d5 exd5 Qxd5 d4 Nf6 Nf3 e6 Be3 cxd4 cxd4 Nc6 Nc3 Qd6',
        idea: { pt: 'Você fica com o peão isolado da dama: peças ativas e ataque em troca de um peão fraco.', en: 'You get the isolated queen’s pawn: active pieces and attack in exchange for a weak pawn.' },
      },
      {
        name: { pt: 'Contra a Francesa: Variante das Trocas', en: 'Against the French: Exchange' },
        moves: 'e4 e6 d4 d5 exd5 exd5 Nf3 Nf6 Bd3 Bd6 O-O O-O Bg5 Bg4 Nbd2 Nbd7 c3',
        idea: { pt: 'Posição simétrica e aberta: desenvolva tudo, roque e dispute a coluna e.', en: 'A symmetrical, open position: develop everything, castle and fight for the e-file.' },
      },
      {
        name: { pt: 'Contra a Caro-Kann: Variante das Trocas', en: 'Against the Caro-Kann: Exchange' },
        moves: 'e4 c6 d4 d5 exd5 cxd5 Bd3 Nc6 c3 Nf6 Bf4 Bg4 Qb3 Qd7 Nd2 e6 Ngf3',
        idea: { pt: 'Bd3 e Bf4 nas melhores diagonais, c3 firma d4. O cavalo vai a e5.', en: 'Bd3 and Bf4 on the best diagonals, c3 props up d4. The knight heads for e5.' },
      },
      {
        name: { pt: 'Contra a Escandinava', en: 'Against the Scandinavian' },
        moves: 'e4 d5 exd5 Qxd5 Nc3 Qa5 d4 Nf6 Nf3 c6 Bc4 Bf5 Bd2 e6 Nd5 Qd8 Nxf6+',
        idea: { pt: 'Você ganha tempos atacando a dama e sai na frente no desenvolvimento.', en: 'You gain tempi by hitting the queen and come out ahead in development.' },
      },
    ],
  },
  {
    id: 'w-london',
    side: 'w',
    levels: [1, 3],
    style: 'solid',
    name: { pt: 'Brancas: Sistema Londres', en: 'White: London System' },
    about: {
      pt: '1.d4 com Bf4 e a mesma formação contra quase tudo. Sólido e difícil de surpreender.',
      en: '1.d4 with Bf4 and the same set-up against almost anything. Solid and hard to surprise.',
    },
    lines: [
      {
        name: { pt: 'Linha principal com ...c5', en: 'Main line with ...c5' },
        moves: 'd4 d5 Bf4 Nf6 e3 c5 c3 Nc6 Nd2 e6 Ngf3 Bd6 Bg3 O-O Bd3 b6 Ne5',
        idea: { pt: 'A pirâmide c3, d4, e3. O cavalo entra em e5 e o ataque vem com f4 e a dama em f3.', en: 'The c3–d4–e3 pyramid. The knight lands on e5 and the attack comes with f4 and the queen on f3.' },
      },
      {
        name: { pt: 'Contra ...[Qb6]', en: 'Against ...[Qb6]' },
        moves: 'd4 d5 Bf4 c5 e3 Nc6 c3 Qb6 Qb3 c4 Qc2 Nf6 Nd2 g6 e4',
        idea: { pt: '[Qb3] responde ao ataque em b2. Depois de ...c4, a dama recua para c2, de onde apoia o avanço e4.', en: '[Qb3] answers the attack on b2. After ...c4 the queen steps back to c2, where it supports the e4 push.' },
      },
      {
        name: { pt: 'Contra ...[Qb6]: o erro ...[Bf5]', en: 'Against ...[Qb6]: the ...[Bf5] mistake' },
        moves: 'd4 d5 Bf4 c5 e3 Nc6 c3 Qb6 Qb3 c4 Qc2 Bf5 Qxf5 Qxb2 Qxd5 Qxa1 Qb5',
        idea: { pt: 'O bispo em f5 parece atacar a sua dama, mas ninguém o defende: capture. As pretas pegam a torre em a1, só que [Qb5] ataca b7 e c4 e você fica melhor.', en: 'The bishop on f5 seems to attack your queen, but nothing defends it: take it. Black grabs the a1 rook, but [Qb5] hits b7 and c4 and you are better.' },
      },
      {
        name: { pt: 'Contra a Índia do Rei', en: 'Against the King’s Indian set-up' },
        moves: 'd4 Nf6 Bf4 g6 Nf3 Bg7 e3 O-O Be2 d6 h3 Nbd7 O-O Qe8 c4 e5 Bh2',
        idea: { pt: 'h3 guarda a casa h2 para o bispo. Contra ...e5 ele recua e continua vivo na diagonal.', en: 'h3 keeps h2 for the bishop. Against ...e5 it steps back and stays alive on the diagonal.' },
      },
      {
        name: { pt: 'Contra ...[Bf5]', en: 'Against ...[Bf5]' },
        moves: 'd4 d5 Bf4 Nf6 e3 Bf5 c4 e6 Nc3 c6 Qb3 Qb6 c5 Qxb3 axb3 Nbd7 b4',
        idea: { pt: 'Com o bispo fora de c8, b7 fica fraco: c4 e Qb3 cobram isso. No final, os peões da ala da dama avançam.', en: 'With the bishop gone from c8, b7 is weak: c4 and Qb3 go after it. In the ending the queenside pawns roll.' },
      },
    ],
  },
  {
    id: 'w-gambit',
    side: 'w',
    levels: [2, 4],
    style: 'attack',
    name: { pt: 'Brancas: Gambito da Dama', en: 'White: Queen’s Gambit' },
    about: {
      pt: '1.d4 e 2.c4: o repertório clássico de quem quer pressão posicional e chega longe com ele.',
      en: '1.d4 and 2.c4: the classical repertoire for positional pressure, and one you can keep forever.',
    },
    lines: [
      {
        name: { pt: 'Recusado: Variante das Trocas', en: 'Declined: Exchange Variation' },
        moves: 'd4 d5 c4 e6 Nc3 Nf6 cxd5 exd5 Bg5 Be7 e3 O-O Bd3 Nbd7 Qc2 Re8 Nge2 c6 O-O',
        idea: { pt: 'Estrutura de Carlsbad. Dois planos: o ataque das minorias com b4–b5, ou f3 e e4 no centro.', en: 'The Carlsbad structure. Two plans: the minority attack with b4–b5, or f3 and e4 in the centre.' },
      },
      {
        name: { pt: 'Aceito', en: 'Accepted' },
        moves: 'd4 d5 c4 dxc4 Nf3 Nf6 e3 e6 Bxc4 c5 O-O a6 dxc5 Bxc5 Qxd8+ Kxd8 Be2',
        idea: { pt: 'Você recupera o peão com desenvolvimento. No final sem damas, o rei preto no centro dá o que jogar.', en: 'You win the pawn back with development. In the queenless ending, Black’s centralised king gives you something to play for.' },
      },
      {
        name: { pt: 'Eslava', en: 'Slav' },
        moves: 'd4 d5 c4 c6 Nf3 Nf6 Nc3 dxc4 a4 Bf5 e3 e6 Bxc4 Bb4 O-O O-O Qe2',
        idea: { pt: 'a4 impede ...b5. Depois de recuperar o peão, Qe2 prepara e4 para tomar o centro.', en: 'a4 stops ...b5. Once the pawn is back, Qe2 prepares e4 to take the centre.' },
      },
      {
        name: { pt: 'Índia do Rei: Clássica', en: 'King’s Indian: Classical' },
        moves: 'd4 Nf6 c4 g6 Nc3 Bg7 e4 d6 Nf3 O-O Be2 e5 O-O Nc6 d5 Ne7 Ne1 Nd7 Nd3 f5 Bd2',
        idea: { pt: 'Corrida de alas: você avança na ala da dama com c5, as pretas atacam o rei. Quem chega primeiro ganha.', en: 'A race on opposite wings: you push on the queenside with c5, Black attacks the king. Whoever gets there first wins.' },
      },
      {
        name: { pt: 'Nimzo-Índia: Rubinstein', en: 'Nimzo-Indian: Rubinstein' },
        moves: 'd4 Nf6 c4 e6 Nc3 Bb4 e3 O-O Bd3 d5 Nf3 c5 O-O Nc6 a3 Bxc3 bxc3 dxc4 Bxc4',
        idea: { pt: 'Você fica com o par de bispos e um centro que pode avançar com e4.', en: 'You keep the bishop pair and a centre ready to advance with e4.' },
      },
    ],
  },
  {
    id: 'b-e5',
    side: 'b',
    levels: [0, 2],
    style: 'simple',
    name: { pt: 'Pretas contra 1.e4: 1...e5', en: 'Black against 1.e4: 1...e5' },
    about: {
      pt: 'A resposta clássica. Você aprende xadrez aberto e os princípios valem em todas as linhas.',
      en: 'The classical reply. You learn open chess, and the principles hold in every line.',
    },
    lines: [
      {
        name: { pt: 'Contra a Italiana', en: 'Against the Italian' },
        moves: 'e4 e5 Nf3 Nc6 Bc4 Bc5 c3 Nf6 d3 d6 O-O O-O Re1 a6 Bb3 Ba7',
        idea: { pt: 'Espelhe o desenvolvimento. ...a6 e ...Ba7 guardam o bispo contra d4 e b4.', en: 'Mirror the development. ...a6 and ...Ba7 tuck the bishop away from d4 and b4.' },
      },
      {
        name: { pt: 'Contra o ataque do Fígado Frito', en: 'Against the Fried Liver attack' },
        moves: 'e4 e5 Nf3 Nc6 Bc4 Nf6 Ng5 d5 exd5 Na5 Bb5+ c6 dxc6 bxc6 Be2 h6 Nf3 e4',
        idea: { pt: 'Nunca retome em d5 com o cavalo. ...Na5 entrega um peão e ganha tempo atrás de tempo.', en: 'Never recapture on d5 with the knight. ...Na5 gives a pawn and gains tempo after tempo.' },
      },
      {
        name: { pt: 'Contra a Ruy López', en: 'Against the Ruy Lopez' },
        moves: 'e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O Be7 Re1 b5 Bb3 d6 c3 O-O h3',
        idea: { pt: 'A Defesa Fechada: e5 fica firme, o roque sai cedo e depois vêm ...Na5 e ...c5.', en: 'The Closed Defence: e5 stays solid, you castle early, then ...Na5 and ...c5.' },
      },
      {
        name: { pt: 'Contra a Escocesa', en: 'Against the Scotch' },
        moves: 'e4 e5 Nf3 Nc6 d4 exd4 Nxd4 Nf6 Nxc6 bxc6 e5 Qe7 Qe2 Nd5 c4 Ba6',
        idea: { pt: '...Qe7 crava o peão e5. O bispo em a6 aperta c4.', en: '...Qe7 pins the e5 pawn. The bishop on a6 presses c4.' },
      },
      {
        name: { pt: 'Contra o Gambito do Rei', en: 'Against the King’s Gambit' },
        moves: 'e4 e5 f4 exf4 Nf3 d5 exd5 Nf6 Bc4 Nxd5 O-O Be7 d4 O-O Bxd5 Qxd5 Bxf4',
        idea: { pt: 'Devolva o peão com ...d5 e desenvolva. O rei branco fica mais exposto que o seu.', en: 'Give the pawn back with ...d5 and develop. White’s king ends up more exposed than yours.' },
      },
      {
        name: { pt: 'Contra o mate do Pastor', en: 'Against the Scholar’s Mate' },
        moves: 'e4 e5 Qh5 Nc6 Bc4 g6 Qf3 Nf6 Ne2 Bg7 Nbc3 d6 d3 O-O',
        idea: { pt: '...g6 e ...Nf6 defendem tudo ganhando tempo. A dama branca saiu cedo e vira alvo.', en: '...g6 and ...Nf6 defend everything with tempo. White’s queen came out early and becomes a target.' },
      },
    ],
  },
  {
    id: 'b-caro',
    side: 'b',
    levels: [1, 4],
    style: 'solid',
    name: { pt: 'Pretas contra 1.e4: Caro-Kann', en: 'Black against 1.e4: Caro-Kann' },
    about: {
      pt: 'Estrutura sólida, bispo de casas claras para fora da cadeia e poucos riscos na abertura.',
      en: 'A solid structure, the light-squared bishop outside the pawn chain and few risks in the opening.',
    },
    lines: [
      {
        name: { pt: 'Clássica', en: 'Classical' },
        moves: 'e4 c6 d4 d5 Nc3 dxe4 Nxe4 Bf5 Ng3 Bg6 h4 h6 Nf3 Nd7 h5 Bh7 Bd3 Bxd3 Qxd3 e6',
        idea: { pt: 'O bispo sai antes de ...e6. Depois da troca em d3, você completa com ...Ngf6, ...Be7 e roque.', en: 'The bishop gets out before ...e6. After the trade on d3 you finish with ...Ngf6, ...Be7 and castling.' },
      },
      {
        name: { pt: 'Avanço', en: 'Advance' },
        moves: 'e4 c6 d4 d5 e5 Bf5 Nf3 e6 Be2 c5 Be3 cxd4 Nxd4 Ne7 O-O Nbc6 Bb5 a6',
        idea: { pt: 'Bispo para fora e depois ...c5 contra a base do centro. O cavalo de e7 vai para c6 ou f5.', en: 'Bishop out, then ...c5 against the base of the centre. The e7 knight goes to c6 or f5.' },
      },
      {
        name: { pt: 'Trocas', en: 'Exchange' },
        moves: 'e4 c6 d4 d5 exd5 cxd5 Bd3 Nc6 c3 Nf6 Bf4 Bg4 Qb3 Qd7 Nd2 e6 Ngf3 Bd6',
        idea: { pt: '...Bg4 antes de ...e6. Trocar o bispo bom das brancas com ...Bd6 alivia a posição.', en: '...Bg4 before ...e6. Trading White’s good bishop with ...Bd6 eases the position.' },
      },
      {
        name: { pt: 'Ataque Panov', en: 'Panov Attack' },
        moves: 'e4 c6 d4 d5 exd5 cxd5 c4 Nf6 Nc3 e6 Nf3 Bb4 cxd5 Nxd5 Bd2 Nc6 Bd3 O-O',
        idea: { pt: 'As brancas ficam com o peão isolado. Bloqueie em d5 e troque peças: o peão fica fraco no final.', en: 'White gets the isolated pawn. Blockade on d5 and trade pieces: the pawn becomes weak in the ending.' },
      },
      {
        name: { pt: 'Dois Cavalos', en: 'Two Knights' },
        moves: 'e4 c6 Nc3 d5 Nf3 Bg4 h3 Bxf3 Qxf3 e6 d4 Nf6 Bd3 dxe4 Nxe4 Qxd4',
        idea: { pt: 'Troque o bispo pelo cavalo e monte a estrutura com ...e6. Se as brancas largarem d4, tome.', en: 'Give the bishop for the knight and set up with ...e6. If White leaves d4 hanging, take it.' },
      },
    ],
  },
  {
    id: 'b-sicilian',
    side: 'b',
    levels: [2, 4],
    style: 'attack',
    name: { pt: 'Pretas contra 1.e4: Siciliana Dragão Acelerado', en: 'Black against 1.e4: Accelerated Dragon' },
    about: {
      pt: 'Jogo desequilibrado desde o primeiro lance, com o bispo em g7 apontado para o centro.',
      en: 'Unbalanced play from move one, with the g7 bishop aimed at the centre.',
    },
    lines: [
      {
        name: { pt: 'Linha principal', en: 'Main line' },
        moves: 'e4 c5 Nf3 Nc6 d4 cxd4 Nxd4 g6 Nc3 Bg7 Be3 Nf6 Bc4 O-O Bb3 d6 f3 Bd7',
        idea: { pt: 'Sem ...d6 cedo, você guarda a chance de jogar ...d5 num lance só. Aqui, com Bb3, ela não veio: jogo de Dragão normal.', en: 'By delaying ...d6 you keep ...d5 in one move. Here, with Bb3, it never came: normal Dragon play.' },
      },
      {
        name: { pt: 'A ruptura ...d5', en: 'The ...d5 break' },
        moves: 'e4 c5 Nf3 Nc6 d4 cxd4 Nxd4 g6 Nc3 Bg7 Be3 Nf6 Be2 O-O O-O d5 exd5 Nxd5 Nxd5 Qxd5',
        idea: { pt: 'Se as brancas jogam devagar, ...d5 num lance só iguala na hora.', en: 'If White plays slowly, ...d5 in one go equalises on the spot.' },
      },
      {
        name: { pt: 'Contra a amarra de Maróczy', en: 'Against the Maróczy Bind' },
        moves: 'e4 c5 Nf3 Nc6 d4 cxd4 Nxd4 g6 c4 Bg7 Be3 Nf6 Nc3 O-O Be2 d6 O-O Bd7 Qd2 Nxd4 Bxd4 Bc6',
        idea: { pt: 'Menos espaço, mas sem fraquezas. Troque um par de cavalos e jogue ...a5 e ...Nd7–c5.', en: 'Less space but no weaknesses. Trade a pair of knights and play ...a5 and ...Nd7–c5.' },
      },
      {
        name: { pt: 'Contra a Alapin', en: 'Against the Alapin' },
        moves: 'e4 c5 c3 Nf6 e5 Nd5 d4 cxd4 cxd4 d6 Nf3 Nc6 Bc4 Nb6 Bb5 dxe5 Nxe5 Bd7',
        idea: { pt: 'O cavalo em d5 provoca os peões. Depois, ...d6 desfaz o centro branco.', en: 'The knight on d5 provokes the pawns. Then ...d6 dissolves White’s centre.' },
      },
    ],
  },
  {
    id: 'b-qgd',
    side: 'b',
    levels: [0, 3],
    style: 'solid',
    name: { pt: 'Pretas contra 1.d4: Gambito da Dama Recusado', en: 'Black against 1.d4: Queen’s Gambit Declined' },
    about: {
      pt: 'Centro firme com ...d5 e ...e6. Serve contra 1.d4, 1.c4 e 1.Nf3 com as mesmas ideias.',
      en: 'A firm centre with ...d5 and ...e6. Works against 1.d4, 1.c4 and 1.Nf3 with the same ideas.',
    },
    lines: [
      {
        name: { pt: 'Linha principal', en: 'Main line' },
        moves: 'd4 d5 c4 e6 Nc3 Nf6 Bg5 Be7 e3 O-O Nf3 h6 Bh4 b6 cxd5 Nxd5 Bxe7 Qxe7',
        idea: { pt: 'A Tartakower: ...b6 resolve o bispo de c8. As trocas aliviam a posição.', en: 'The Tartakower: ...b6 solves the c8 bishop. The trades ease the position.' },
      },
      {
        name: { pt: 'Contra as Trocas', en: 'Against the Exchange' },
        moves: 'd4 d5 c4 e6 Nc3 Nf6 cxd5 exd5 Bg5 Be7 e3 c6 Bd3 Nbd7 Qc2 O-O Nf3 Re8',
        idea: { pt: '...c6 e ...Re8, depois o cavalo vai de d7 a f8 para cobrir h7 e liberar o bispo.', en: '...c6 and ...Re8, then the knight goes d7–f8 to cover h7 and free the bishop.' },
      },
      {
        name: { pt: 'Contra o Londres', en: 'Against the London' },
        moves: 'd4 d5 Bf4 Nf6 e3 c5 c3 Nc6 Nd2 e6 Ngf3 Bd6 Bg3 O-O Bd3 b6',
        idea: { pt: '...Bd6 desafia o bispo de f4. Depois ...b6 e ...Bb7, com ...Qe7 e ...e5 no plano.', en: '...Bd6 challenges the f4 bishop. Then ...b6 and ...Bb7, with ...Qe7 and ...e5 in mind.' },
      },
      {
        name: { pt: 'Contra o Catalão', en: 'Against the Catalan' },
        moves: 'd4 d5 c4 e6 Nf3 Nf6 g3 Be7 Bg2 O-O O-O dxc4 Qc2 a6 Qxc4 b5 Qc2 Bb7',
        idea: { pt: 'Tome em c4 e use o tempo que as brancas gastam para recuperar o peão: ...a6, ...b5 e ...Bb7.', en: 'Take on c4 and use the time White spends getting the pawn back: ...a6, ...b5 and ...Bb7.' },
      },
    ],
  },
  {
    id: 'b-kid',
    side: 'b',
    levels: [2, 4],
    style: 'attack',
    name: { pt: 'Pretas contra 1.d4: Índia do Rei', en: 'Black against 1.d4: King’s Indian' },
    about: {
      pt: 'Você deixa as brancas tomarem o centro e depois bate nele. Ataque direto ao rei.',
      en: 'You let White take the centre and then hit it. A direct attack on the king.',
    },
    lines: [
      {
        name: { pt: 'Clássica', en: 'Classical' },
        moves: 'd4 Nf6 c4 g6 Nc3 Bg7 e4 d6 Nf3 O-O Be2 e5 O-O Nc6 d5 Ne7 Ne1 Nd7 Nd3 f5',
        idea: { pt: 'Centro fechado: ...f5, depois ...f4 e os peões g e h avançam contra o rei.', en: 'Closed centre: ...f5, then ...f4, and the g- and h-pawns roll at the king.' },
      },
      {
        name: { pt: 'Sämisch', en: 'Sämisch' },
        moves: 'd4 Nf6 c4 g6 Nc3 Bg7 e4 d6 f3 O-O Be3 e5 d5 Nh5 Qd2 f5 O-O-O Nd7',
        idea: { pt: 'Roques opostos. ...Nh5 e ...f5 abrem a sua ala; não perca tempo.', en: 'Opposite-side castling. ...Nh5 and ...f5 open your wing; waste no time.' },
      },
      {
        name: { pt: 'Fianqueto', en: 'Fianchetto' },
        moves: 'd4 Nf6 c4 g6 Nf3 Bg7 g3 O-O Bg2 d6 O-O Nbd7 Nc3 e5 e4 c6 h3 Qb6',
        idea: { pt: 'Contra o fianqueto, o jogo é no centro: ...c6 e ...Qb6 pressionam d4 e b2.', en: 'Against the fianchetto the game is in the centre: ...c6 and ...Qb6 press d4 and b2.' },
      },
      {
        name: { pt: 'Contra o Londres', en: 'Against the London' },
        moves: 'd4 Nf6 Bf4 g6 Nf3 Bg7 e3 O-O Be2 d6 h3 Nbd7 O-O Qe8 c4 e5 Bh2 Ne4',
        idea: { pt: '...Qe8 apoia ...e5 sem bloquear nada. O bispo de Londres fica olhando para um peão.', en: '...Qe8 supports ...e5 without blocking anything. The London bishop ends up staring at a pawn.' },
      },
    ],
  },
];

export const findRepertoire = (id: string): Repertoire | undefined => REPERTOIRES.find((repertoire) => repertoire.id === id);
