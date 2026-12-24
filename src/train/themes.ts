import type { Text } from '../i18n';

export interface Theme {
  id: string;
  name: Text;
  /** o que é, em uma frase */
  about: Text;
}

export interface ThemeGroup {
  id: 'tactics' | 'mates' | 'patterns' | 'endgames' | 'phases';
  themes: Theme[];
}

const theme = (id: string, pt: string, en: string, aboutPt: string, aboutEn: string): Theme => ({
  id,
  name: { pt, en },
  about: { pt: aboutPt, en: aboutEn },
});

/** Os temas do banco de problemas que o app oferece para treino, com nome e explicação nas duas línguas. */
export const THEME_GROUPS: ThemeGroup[] = [
  {
    id: 'tactics',
    themes: [
      theme('hangingPiece', 'Peça pendurada', 'Hanging piece', 'Uma peça sem defesa, ou mal defendida, que pode ser capturada de graça.', 'A piece with no defender, or too few, that can be taken for free.'),
      theme('fork', 'Garfo', 'Fork', 'Uma peça ataca duas ou mais ao mesmo tempo.', 'One piece attacks two or more at once.'),
      theme('pin', 'Cravada', 'Pin', 'Uma peça não pode sair do lugar porque atrás dela há outra mais valiosa.', 'A piece cannot move because something more valuable stands behind it.'),
      theme('skewer', 'Espeto', 'Skewer', 'A peça mais valiosa é atacada, sai, e a de trás é capturada.', 'The more valuable piece is attacked, moves away, and the one behind is taken.'),
      theme('discoveredAttack', 'Ataque descoberto', 'Discovered attack', 'Uma peça sai da frente e abre o ataque de outra.', 'A piece steps aside and opens the attack of another.'),
      theme('discoveredCheck', 'Xeque descoberto', 'Discovered check', 'A peça que sai da frente abre um xeque, e ainda pode atacar outra coisa.', 'The piece that steps aside opens a check, and can attack something else too.'),
      theme('doubleCheck', 'Xeque duplo', 'Double check', 'Duas peças dão xeque ao mesmo tempo. O rei é obrigado a andar.', 'Two pieces give check at once. The king has to move.'),
      theme('capturingDefender', 'Capturar o defensor', 'Capture the defender', 'Eliminar a peça que defende o alvo.', 'Remove the piece that guards the target.'),
      theme('deflection', 'Desvio', 'Deflection', 'Tirar uma peça da casa onde ela cumpre uma tarefa de defesa.', 'Drag a piece away from the square where it is doing a defensive job.'),
      theme('attraction', 'Atração', 'Attraction', 'Forçar uma peça, quase sempre o rei, a ir para uma casa ruim.', 'Force a piece, usually the king, onto a bad square.'),
      theme('trappedPiece', 'Peça presa', 'Trapped piece', 'Uma peça sem casas de fuga, que acaba capturada.', 'A piece with no escape squares that ends up lost.'),
      theme('interference', 'Interferência', 'Interference', 'Colocar uma peça no caminho entre duas peças adversárias que se defendem.', 'Put a piece between two enemy pieces that protect each other.'),
      theme('clearance', 'Desobstrução', 'Clearance', 'Liberar uma casa ou uma linha, muitas vezes com sacrifício.', 'Clear a square or a line, often with a sacrifice.'),
      theme('xRayAttack', 'Raio-x', 'X-ray', 'Uma peça ataca ou defende através de outra.', 'A piece attacks or defends through another one.'),
      theme('intermezzo', 'Lance intermediário', 'In-between move', 'Antes da recaptura óbvia, um lance mais forte no meio do caminho.', 'Before the obvious recapture, a stronger move in between.'),
      theme('sacrifice', 'Sacrifício', 'Sacrifice', 'Entregar material para ganhar mais adiante.', 'Give up material to win more later.'),
      theme('quietMove', 'Lance quieto', 'Quiet move', 'Um lance sem xeque nem captura que deixa uma ameaça sem resposta.', 'A move with no check or capture that sets up a threat with no answer.'),
      theme('defensiveMove', 'Lance de defesa', 'Defensive move', 'O único lance, ou o mais preciso, para não perder material.', 'The only move, or the most precise one, to avoid losing material.'),
      theme('zugzwang', 'Zugzwang', 'Zugzwang', 'O adversário está bem, mas qualquer lance que fizer piora a posição dele.', 'The opponent is fine, but any move they make hurts their position.'),
      theme('advancedPawn', 'Peão avançado', 'Advanced pawn', 'Um peão perto de promover decide a partida.', 'A pawn close to promotion decides the game.'),
      theme('promotion', 'Promoção', 'Promotion', 'Levar o peão até o fim, ou usar a ameaça de promover.', 'Get a pawn to the end, or use the threat of promoting.'),
      theme('underPromotion', 'Subpromoção', 'Underpromotion', 'Promover a cavalo, torre ou bispo é melhor que promover a dama.', 'Promoting to a knight, rook or bishop beats promoting to a queen.'),
      theme('exposedKing', 'Rei exposto', 'Exposed king', 'Um rei com poucos defensores por perto.', 'A king with few defenders around it.'),
      theme('kingsideAttack', 'Ataque na ala do rei', 'Kingside attack', 'Ataque ao rei que rocou pequeno.', 'An attack on a king castled short.'),
      theme('queensideAttack', 'Ataque na ala da dama', 'Queenside attack', 'Ataque ao rei que rocou grande.', 'An attack on a king castled long.'),
      theme('attackingF2F7', 'Ataque a f2 e f7', 'Attacking f2 and f7', 'O ponto mais fraco no começo da partida, defendido só pelo rei.', 'The weakest point early in the game, guarded only by the king.'),
    ],
  },
  {
    id: 'mates',
    themes: [
      theme('mateIn1', 'Mate em 1', 'Mate in 1', 'Um lance e acabou.', 'One move and it is over.'),
      theme('mateIn2', 'Mate em 2', 'Mate in 2', 'Dois lances seus, com uma resposta forçada no meio.', 'Two moves of yours with a forced reply in between.'),
      theme('mateIn3', 'Mate em 3', 'Mate in 3', 'Três lances seus. Calcule até o fim antes de jogar.', 'Three moves of yours. Calculate to the end before playing.'),
      theme('mateIn4', 'Mate em 4', 'Mate in 4', 'Quatro lances seus.', 'Four moves of yours.'),
      theme('mateIn5', 'Mate em 5 ou mais', 'Mate in 5 or more', 'Sequências longas de mate.', 'Long mating sequences.'),
    ],
  },
  {
    id: 'patterns',
    themes: [
      theme('backRankMate', 'Mate do corredor', 'Back rank mate', 'Torre ou dama dá xeque na última fileira e o rei está preso atrás dos próprios peões.', 'A rook or queen checks on the back rank and the king is stuck behind its own pawns.'),
      theme('smotheredMate', 'Mate sufocado', 'Smothered mate', 'Um cavalo dá mate em um rei cercado pelas próprias peças.', 'A knight mates a king boxed in by its own pieces.'),
      theme('anastasiaMate', 'Mate de Anastásia', 'Anastasia’s mate', 'Cavalo e torre prendem o rei na borda, contra uma peça dele mesmo.', 'Knight and rook trap the king on the edge against one of its own pieces.'),
      theme('arabianMate', 'Mate árabe', 'Arabian mate', 'Torre e cavalo dão mate no rei no canto.', 'Rook and knight mate the king in the corner.'),
      theme('bodenMate', 'Mate de Boden', 'Boden’s mate', 'Dois bispos em diagonais cruzadas, com o rei travado pelas próprias peças.', 'Two bishops on crossing diagonals, with the king blocked by its own pieces.'),
      theme('doubleBishopMate', 'Mate dos dois bispos', 'Double bishop mate', 'Dois bispos em diagonais vizinhas dão mate.', 'Two bishops on neighbouring diagonals deliver mate.'),
      theme('dovetailMate', 'Mate cauda de andorinha', 'Dovetail mate', 'A dama dá mate na diagonal e as duas casas de fuga estão ocupadas por peças do próprio rei.', 'The queen mates on the diagonal and both escape squares hold the king’s own pieces.'),
      theme('swallowstailMate', 'Mate rabo de andorinha', 'Swallow’s tail mate', 'A dama dá mate de frente e as casas de trás, na diagonal, estão bloqueadas.', 'The queen mates head-on and the diagonal squares behind the king are blocked.'),
      theme('epauletteMate', 'Mate das dragonas', 'Epaulette mate', 'O rei tem uma peça própria de cada lado, como dragonas, e não consegue fugir da dama.', 'The king has one of its own pieces on each side, like epaulettes, and cannot escape the queen.'),
      theme('hookMate', 'Mate do gancho', 'Hook mate', 'Torre, cavalo e peão se protegem em cadeia e dão mate.', 'Rook, knight and pawn protect each other in a chain and mate.'),
      theme('operaMate', 'Mate da ópera', 'Opera mate', 'Torre dá mate na última fileira, protegida por um bispo.', 'A rook mates on the back rank, protected by a bishop.'),
      theme('pillsburysMate', 'Mate de Pillsbury', 'Pillsbury’s mate', 'Torre e bispo dão mate no rei rocado pela coluna g aberta.', 'Rook and bishop mate the castled king along the open g-file.'),
      theme('morphysMate', 'Mate de Morphy', 'Morphy’s mate', 'O bispo dá o xeque na grande diagonal e a torre fecha a coluna ao lado.', 'The bishop checks on the long diagonal and the rook seals the file next to the king.'),
      theme('cornerMate', 'Mate no canto', 'Corner mate', 'Torre e cavalo dão mate no rei preso no canto pelo próprio peão.', 'Rook and knight mate a king held in the corner by its own pawn.'),
      theme('killBoxMate', 'Mate da caixa', 'Kill box mate', 'A dama cobre as casas de fuga e a torre dá o mate ao lado do rei.', 'The queen covers the escape squares and the rook mates next to the king.'),
      theme('triangleMate', 'Mate do triângulo', 'Triangle mate', 'Dama e torre formam um triângulo com o rei.', 'Queen and rook form a triangle with the king.'),
      theme('balestraMate', 'Mate de Balestra', 'Balestra mate', 'O bispo dá o mate e a dama tira as casas de fuga.', 'The bishop gives mate and the queen takes away the escape squares.'),
      theme('blindSwineMate', 'Mate dos porcos cegos', 'Blind swine mate', 'Duas torres na sétima fileira dão mate no rei.', 'Two rooks on the seventh rank mate the king.'),
      theme('vukovicMate', 'Mate de Vuković', 'Vuković’s mate', 'A torre dá mate na borda, protegida, enquanto o cavalo cobre as casas de fuga.', 'A protected rook mates on the edge while the knight covers the escape squares.'),
    ],
  },
  {
    id: 'endgames',
    themes: [
      theme('pawnEndgame', 'Finais de peões', 'Pawn endgames', 'Só reis e peões.', 'Only kings and pawns.'),
      theme('rookEndgame', 'Finais de torres', 'Rook endgames', 'Os finais mais comuns de todos.', 'The most common endgames of all.'),
      theme('bishopEndgame', 'Finais de bispos', 'Bishop endgames', 'Bispos e peões.', 'Bishops and pawns.'),
      theme('knightEndgame', 'Finais de cavalos', 'Knight endgames', 'Cavalos e peões.', 'Knights and pawns.'),
      theme('queenEndgame', 'Finais de damas', 'Queen endgames', 'Damas e peões.', 'Queens and pawns.'),
      theme('queenRookEndgame', 'Finais de dama e torre', 'Queen and rook endgames', 'Só damas, torres e peões.', 'Only queens, rooks and pawns.'),
    ],
  },
  {
    id: 'phases',
    themes: [
      theme('opening', 'Abertura', 'Opening', 'Táticas dos primeiros lances.', 'Tactics from the first moves.'),
      theme('middlegame', 'Meio-jogo', 'Middlegame', 'Táticas com muitas peças no tabuleiro.', 'Tactics with many pieces on the board.'),
      theme('endgame', 'Final', 'Endgame', 'Táticas com poucas peças.', 'Tactics with few pieces left.'),
    ],
  },
];

/** Poucos temas por nível, do mais útil para o menos: a lista inteira assusta quem está começando. */
const FIRST_THEMES: Record<number, string[]> = {
  0: ['hangingPiece', 'mateIn1', 'fork', 'pin', 'backRankMate', 'promotion'],
  1: ['hangingPiece', 'fork', 'pin', 'skewer', 'discoveredAttack', 'mateIn1', 'mateIn2', 'backRankMate'],
  2: ['fork', 'discoveredAttack', 'capturingDefender', 'deflection', 'trappedPiece', 'mateIn2', 'defensiveMove', 'pawnEndgame'],
  3: ['deflection', 'attraction', 'intermezzo', 'defensiveMove', 'sacrifice', 'mateIn3', 'pawnEndgame', 'rookEndgame'],
  4: ['quietMove', 'intermezzo', 'interference', 'clearance', 'defensiveMove', 'zugzwang', 'mateIn4', 'rookEndgame'],
};

/** Os temas que a tela mostra de cara: primeiro os fracos da pessoa, depois os do nível dela. */
export const themesFor = (level: number, weak: readonly string[] = []): Theme[] =>
  [...new Set([...weak.slice(0, 3), ...(FIRST_THEMES[level] ?? FIRST_THEMES[1])])].map((id) => byId.get(id)).filter((item): item is Theme => item !== undefined).slice(0, 8);

const byId = new Map(THEME_GROUPS.flatMap((group) => group.themes).map((item) => [item.id, item]));
export const findTheme = (id: string): Theme | undefined => byId.get(id);
