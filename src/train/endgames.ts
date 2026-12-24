import type { Text } from '../i18n';

/** Um final para jogar contra o motor na força máxima. Quem treina é sempre o lado que joga primeiro. */
export interface Endgame {
  id: string;
  /** nível do curso em que ele costuma ser estudado */
  level: number;
  name: Text;
  text: Text;
  fen: string;
  goal: 'mate' | 'draw' | 'promote';
  maxMoves: number;
  /** a ideia que resolve, mostrada depois de conseguir */
  idea: Text;
}

export const ENDGAMES: Endgame[] = [
  {
    id: 'two-rooks',
    level: 0,
    name: { pt: 'Mate com duas torres', en: 'Two-rook mate' },
    text: { pt: 'Dê mate com as duas torres. Uma corta a fileira, a outra dá o xeque.', en: 'Checkmate with the two rooks. One cuts off a rank, the other gives check.' },
    fen: '8/8/8/4k3/8/8/8/RR2K3 w - - 0 1',
    goal: 'mate',
    maxMoves: 12,
    idea: { pt: 'A escadinha: as torres se revezam, uma fileira por vez, até a borda.', en: 'The ladder: the rooks take turns, one rank at a time, until the edge.' },
  },
  {
    id: 'queen',
    level: 0,
    name: { pt: 'Mate de dama', en: 'Queen mate' },
    text: { pt: 'Dê mate com rei e dama. Cuidado para não afogar o rei.', en: 'Checkmate with king and queen. Careful not to stalemate.' },
    fen: '8/8/8/4k3/8/8/8/1Q2K3 w - - 0 1',
    goal: 'mate',
    maxMoves: 16,
    idea: { pt: 'A dama prende o rei numa caixa cada vez menor; o seu rei chega para ajudar no mate.', en: 'The queen shuts the king in a shrinking box; your king comes over to help with the mate.' },
  },
  {
    id: 'rook',
    level: 0,
    name: { pt: 'Mate de torre', en: 'Rook mate' },
    text: { pt: 'Dê mate com rei e torre.', en: 'Checkmate with king and rook.' },
    fen: '8/8/8/4k3/8/8/8/R3K3 w - - 0 1',
    goal: 'mate',
    maxMoves: 24,
    idea: { pt: 'Os reis ficam frente a frente (oposição) e a torre dá o xeque que empurra o rei uma fileira.', en: 'The kings face each other (opposition) and the rook check pushes the king back one rank.' },
  },
  {
    id: 'pawn-win',
    level: 1,
    name: { pt: 'Rei e peão: ganhar', en: 'King and pawn: winning' },
    text: { pt: 'Leve o peão até a promoção. O rei vai na frente do peão.', en: 'Take the pawn to promotion. The king goes in front of the pawn.' },
    fen: '8/8/4k3/8/4K3/8/4P3/8 w - - 0 1',
    goal: 'promote',
    maxMoves: 20,
    idea: { pt: 'Rei na frente do peão e com a oposição: o rei adversário tem de ceder o caminho.', en: 'King in front of the pawn and holding the opposition: the enemy king has to give way.' },
  },
  {
    id: 'pawn-draw',
    level: 1,
    name: { pt: 'Rei e peão: empatar', en: 'King and pawn: drawing' },
    text: { pt: 'Você está com o rei sozinho. Segure o empate.', en: 'You have the bare king. Hold the draw.' },
    fen: '8/8/8/3k4/3p4/8/3K4/8 w - - 0 1',
    goal: 'draw',
    maxMoves: 14,
    idea: { pt: 'Fique na frente do peão e, quando o rei dele avançar, tome a oposição. Na última fileira, recue reto.', en: 'Stay in front of the pawn and take the opposition when his king steps forward. On the back rank, retreat straight.' },
  },
  {
    id: 'breakthrough',
    level: 1,
    name: { pt: 'Ruptura de peões', en: 'Pawn breakthrough' },
    text: { pt: 'Três peões contra três, um de frente para o outro. Faça uma dama.', en: 'Three pawns against three, face to face. Make a queen.' },
    fen: '7k/ppp5/8/PPP5/8/8/8/7K w - - 0 1',
    goal: 'promote',
    maxMoves: 8,
    idea: { pt: 'O peão do meio avança primeiro. Qualquer captura abre caminho para outro peão passar.', en: 'The middle pawn goes first. Whichever way it is taken, another pawn gets through.' },
  },
  {
    id: 'reti',
    level: 2,
    name: { pt: 'O estudo de Réti', en: 'The Réti study' },
    text: { pt: 'Seu rei parece longe de tudo. Mesmo assim dá para empatar.', en: 'Your king looks far from everything. It can still draw.' },
    fen: '7K/8/k1P5/7p/8/8/8/8 w - - 0 1',
    goal: 'draw',
    maxMoves: 8,
    idea: { pt: 'O rei anda na diagonal e ameaça duas coisas ao mesmo tempo: apoiar o próprio peão e alcançar o do adversário.', en: 'The king walks the diagonal with two threats at once: supporting its own pawn and catching the enemy one.' },
  },
  {
    id: 'wrong-bishop',
    level: 2,
    name: { pt: 'Bispo errado', en: 'Wrong bishop' },
    text: { pt: 'Peão de torre e bispo da cor errada. Segure o empate com o rei sozinho.', en: 'Rook pawn and the wrong-coloured bishop. Hold the draw with the bare king.' },
    fen: '6k1/8/8/8/7P/6K1/8/5B2 b - - 0 1',
    goal: 'draw',
    maxMoves: 14,
    idea: { pt: 'O bispo não controla a casa de promoção. Com o rei no canto, não há como tirá-lo de lá.', en: 'The bishop does not control the promotion square. With the king in the corner, nothing can drive it out.' },
  },
  {
    id: 'queen-vs-pawn',
    level: 2,
    name: { pt: 'Dama contra peão na sétima', en: 'Queen against a pawn on the seventh' },
    text: { pt: 'O peão está a um passo de promover. Ganhe mesmo assim.', en: 'The pawn is one step from promoting. Win anyway.' },
    fen: '7K/8/8/8/8/8/3pk3/1Q6 w - - 0 1',
    goal: 'mate',
    maxMoves: 40,
    idea: { pt: 'Xeques em escada obrigam o rei a entrar na frente do peão. Cada vez que isso acontece, o seu rei chega uma casa mais perto.', en: 'Staircase checks force the king in front of its pawn. Each time that happens, your king comes one square closer.' },
  },
  {
    id: 'lucena',
    level: 3,
    name: { pt: 'Posição de Lucena', en: 'Lucena position' },
    text: { pt: 'Seu rei está preso na frente do peão. Promova.', en: 'Your king is stuck in front of the pawn. Promote.' },
    fen: '6K1/4k1P1/8/8/8/8/7r/5R2 w - - 0 1',
    goal: 'promote',
    maxMoves: 20,
    idea: { pt: 'A ponte: a torre vai à quarta fileira para depois tapar os xeques do adversário.', en: 'Building the bridge: the rook goes to the fourth rank so it can later block the checks.' },
  },
  {
    id: 'philidor',
    level: 3,
    name: { pt: 'Defesa de Philidor', en: 'Philidor defence' },
    text: { pt: 'Torre e peão contra torre. Você defende: segure o empate.', en: 'Rook and pawn against rook. You are defending: hold the draw.' },
    fen: '4k3/R7/8/3KP3/8/8/8/1r6 b - - 0 1',
    goal: 'draw',
    maxMoves: 20,
    idea: { pt: 'A torre fica na sexta fileira até o peão avançar para lá. Aí ela desce e dá xeques por trás.', en: 'The rook waits on the sixth rank until the pawn advances there. Then it drops back and checks from behind.' },
  },
  {
    id: 'two-bishops',
    level: 3,
    name: { pt: 'Mate com dois bispos', en: 'Two-bishop mate' },
    text: { pt: 'Dê mate com o par de bispos.', en: 'Checkmate with the bishop pair.' },
    fen: '8/8/8/4k3/8/8/8/2B1KB2 w - - 0 1',
    goal: 'mate',
    maxMoves: 30,
    idea: { pt: 'Os bispos lado a lado fazem uma parede. Rei e bispos levam o rei adversário para um canto.', en: 'Side by side, the bishops form a wall. King and bishops drive the enemy king into a corner.' },
  },
  {
    id: 'bishop-knight',
    level: 4,
    name: { pt: 'Mate de bispo e cavalo', en: 'Bishop and knight mate' },
    text: { pt: 'O mate básico mais difícil. Você tem 50 lances.', en: 'The hardest basic mate. You have 50 moves.' },
    fen: '8/8/8/4k3/8/8/8/1N2KB2 w - - 0 1',
    goal: 'mate',
    maxMoves: 50,
    idea: { pt: 'O mate só sai no canto da cor do bispo. Leve o rei para a borda e depois para o canto certo, com a manobra em W do cavalo.', en: 'Mate only works in the corner of the bishop’s colour. Drive the king to the edge, then to the right corner with the knight’s W manoeuvre.' },
  },
];
