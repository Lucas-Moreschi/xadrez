import { Chess } from 'chess.js';
import type { Text } from '../i18n';

/**
 * Nomes das aberturas mais comuns, cada uma definida pela sequência de lances que leva a ela.
 * Serve para dar nome à abertura de uma partida e para saber até onde os lances são "de teoria".
 * Formato: [nome em português, nome em inglês, lances].
 */
const TABLE: Array<[string, string, string]> = [
  ['Abertura do Peão do Rei', "King's Pawn Opening", 'e4'],
  ['Abertura do Peão da Dama', "Queen's Pawn Opening", 'd4'],
  ['Abertura Inglesa', 'English Opening', 'c4'],
  ['Abertura Réti', 'Réti Opening', 'Nf3'],
  ['Abertura Bird', "Bird's Opening", 'f4'],
  ['Abertura Larsen', "Larsen's Opening", 'b3'],
  ['Abertura Polonesa', 'Polish Opening', 'b4'],
  ['Ataque Grob', "Grob's Attack", 'g4'],
  ["Abertura Van't Kruijs", "Van't Kruijs Opening", 'e3'],
  ['Ataque Índio do Rei', "King's Indian Attack", 'Nf3 d5 g3'],
  ['Abertura Réti: Gambito', 'Réti Opening: Réti Gambit', 'Nf3 d5 c4'],
  ['Abertura Zukertort', 'Zukertort Opening', 'Nf3 Nf6'],
  ['Ataque Nimzo-Larsen', 'Nimzo-Larsen Attack', 'b3 e5 Bb2'],

  ['Jogo Aberto', 'Open Game', 'e4 e5'],
  ['Abertura do Cavalo do Rei', "King's Knight Opening", 'e4 e5 Nf3'],
  ['Defesa Petrov', "Petrov's Defense", 'e4 e5 Nf3 Nf6'],
  ['Petrov: Gambito Stafford', 'Petrov: Stafford Gambit', 'e4 e5 Nf3 Nf6 Nxe5 Nc6'],
  ['Defesa Philidor', 'Philidor Defense', 'e4 e5 Nf3 d6'],
  ['Gambito Elefante', 'Elephant Gambit', 'e4 e5 Nf3 d5'],
  ['Gambito Letão', 'Latvian Gambit', 'e4 e5 Nf3 f5'],
  ['Defesa Damiano', 'Damiano Defense', 'e4 e5 Nf3 f6'],
  ['Abertura Italiana', 'Italian Game', 'e4 e5 Nf3 Nc6 Bc4'],
  ['Giuoco Piano', 'Giuoco Piano', 'e4 e5 Nf3 Nc6 Bc4 Bc5'],
  ['Giuoco Pianissimo', 'Giuoco Pianissimo', 'e4 e5 Nf3 Nc6 Bc4 Bc5 d3'],
  ['Italiana: linha com c3', 'Italian: c3 line', 'e4 e5 Nf3 Nc6 Bc4 Bc5 c3'],
  ['Gambito Evans', 'Evans Gambit', 'e4 e5 Nf3 Nc6 Bc4 Bc5 b4'],
  ['Defesa Húngara', 'Hungarian Defense', 'e4 e5 Nf3 Nc6 Bc4 Be7'],
  ['Italiana: Gambito Blackburne Shilling', 'Italian: Blackburne Shilling Gambit', 'e4 e5 Nf3 Nc6 Bc4 Nd4'],
  ['Defesa dos Dois Cavalos', 'Two Knights Defense', 'e4 e5 Nf3 Nc6 Bc4 Nf6'],
  ['Dois Cavalos: Ataque do Cavalo', 'Two Knights: Knight Attack', 'e4 e5 Nf3 Nc6 Bc4 Nf6 Ng5'],
  ['Ataque Fegatello (Fried Liver)', 'Fried Liver Attack', 'e4 e5 Nf3 Nc6 Bc4 Nf6 Ng5 d5 exd5 Nxd5 Nxf7'],
  ['Ruy López (Espanhola)', 'Ruy López', 'e4 e5 Nf3 Nc6 Bb5'],
  ['Ruy López: Defesa Morphy', 'Ruy López: Morphy Defense', 'e4 e5 Nf3 Nc6 Bb5 a6'],
  ['Ruy López: Variante das Trocas', 'Ruy López: Exchange Variation', 'e4 e5 Nf3 Nc6 Bb5 a6 Bxc6'],
  ['Ruy López: Defesa Berlinesa', 'Ruy López: Berlin Defense', 'e4 e5 Nf3 Nc6 Bb5 Nf6'],
  ['Ruy López: Fechada', 'Ruy López: Closed', 'e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O Be7'],
  ['Ruy López: Aberta', 'Ruy López: Open', 'e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O Nxe4'],
  ['Abertura Escocesa', 'Scotch Game', 'e4 e5 Nf3 Nc6 d4'],
  ['Gambito Escocês', 'Scotch Gambit', 'e4 e5 Nf3 Nc6 d4 exd4 Bc4'],
  ['Abertura dos Três Cavalos', 'Three Knights Opening', 'e4 e5 Nf3 Nc6 Nc3'],
  ['Abertura dos Quatro Cavalos', 'Four Knights Game', 'e4 e5 Nf3 Nc6 Nc3 Nf6'],
  ['Abertura Ponziani', 'Ponziani Opening', 'e4 e5 Nf3 Nc6 c3'],
  ['Gambito do Rei', "King's Gambit", 'e4 e5 f4'],
  ['Gambito do Rei Aceito', "King's Gambit Accepted", 'e4 e5 f4 exf4'],
  ['Abertura Vienense', 'Vienna Game', 'e4 e5 Nc3'],
  ['Abertura do Bispo', "Bishop's Opening", 'e4 e5 Bc4'],
  ['Ataque da Dama Precoce', 'Wayward Queen Attack', 'e4 e5 Qh5'],
  ['Tentativa de Mate do Pastor', "Scholar's Mate attempt", 'e4 e5 Bc4 Nc6 Qh5'],
  ['Abertura do Centro', 'Center Game', 'e4 e5 d4 exd4 Qxd4'],
  ['Gambito Dinamarquês', 'Danish Gambit', 'e4 e5 d4 exd4 c3'],

  ['Defesa Siciliana', 'Sicilian Defense', 'e4 c5'],
  ['Siciliana: Variante Alapin', 'Sicilian: Alapin Variation', 'e4 c5 c3'],
  ['Siciliana Fechada', 'Sicilian: Closed', 'e4 c5 Nc3'],
  ['Siciliana: Gambito Smith-Morra', 'Sicilian: Smith-Morra Gambit', 'e4 c5 d4 cxd4 c3'],
  ['Siciliana: Ataque Rossolimo', 'Sicilian: Rossolimo Attack', 'e4 c5 Nf3 Nc6 Bb5'],
  ['Siciliana: Ataque Moscou', 'Sicilian: Moscow Attack', 'e4 c5 Nf3 d6 Bb5+'],
  ['Siciliana Aberta', 'Sicilian: Open', 'e4 c5 Nf3 d6 d4 cxd4 Nxd4'],
  ['Siciliana: Variante Najdorf', 'Sicilian: Najdorf Variation', 'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6'],
  ['Siciliana: Variante do Dragão', 'Sicilian: Dragon Variation', 'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 g6'],
  ['Siciliana: Variante Clássica', 'Sicilian: Classical Variation', 'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 Nc6'],
  ['Siciliana: Scheveningen', 'Sicilian: Scheveningen Variation', 'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 e6'],
  ['Siciliana: Sveshnikov', 'Sicilian: Sveshnikov Variation', 'e4 c5 Nf3 Nc6 d4 cxd4 Nxd4 Nf6 Nc3 e5'],
  ['Siciliana: Dragão Acelerado', 'Sicilian: Accelerated Dragon', 'e4 c5 Nf3 Nc6 d4 cxd4 Nxd4 g6'],
  ['Siciliana: Taimanov', 'Sicilian: Taimanov Variation', 'e4 c5 Nf3 e6 d4 cxd4 Nxd4 Nc6'],
  ['Siciliana: Kan', 'Sicilian: Kan Variation', 'e4 c5 Nf3 e6 d4 cxd4 Nxd4 a6'],

  ['Defesa Francesa', 'French Defense', 'e4 e6'],
  ['Francesa: Variante do Avanço', 'French: Advance Variation', 'e4 e6 d4 d5 e5'],
  ['Francesa: Variante das Trocas', 'French: Exchange Variation', 'e4 e6 d4 d5 exd5'],
  ['Francesa: Variante Tarrasch', 'French: Tarrasch Variation', 'e4 e6 d4 d5 Nd2'],
  ['Francesa: Variante Winawer', 'French: Winawer Variation', 'e4 e6 d4 d5 Nc3 Bb4'],
  ['Francesa: Variante Clássica', 'French: Classical Variation', 'e4 e6 d4 d5 Nc3 Nf6'],
  ['Francesa: Rubinstein', 'French: Rubinstein Variation', 'e4 e6 d4 d5 Nc3 dxe4'],

  ['Defesa Caro-Kann', 'Caro-Kann Defense', 'e4 c6'],
  ['Caro-Kann: Variante do Avanço', 'Caro-Kann: Advance Variation', 'e4 c6 d4 d5 e5'],
  ['Caro-Kann: Variante das Trocas', 'Caro-Kann: Exchange Variation', 'e4 c6 d4 d5 exd5 cxd5'],
  ['Caro-Kann: Ataque Panov', 'Caro-Kann: Panov Attack', 'e4 c6 d4 d5 exd5 cxd5 c4'],
  ['Caro-Kann: Variante Clássica', 'Caro-Kann: Classical Variation', 'e4 c6 d4 d5 Nc3 dxe4 Nxe4 Bf5'],

  ['Defesa Escandinava', 'Scandinavian Defense', 'e4 d5'],
  ['Escandinava: Linha Principal', 'Scandinavian: Main Line', 'e4 d5 exd5 Qxd5 Nc3 Qa5'],
  ['Escandinava Moderna', 'Scandinavian: Modern Variation', 'e4 d5 exd5 Nf6'],
  ['Defesa Alekhine', "Alekhine's Defense", 'e4 Nf6'],
  ['Defesa Pirc', 'Pirc Defense', 'e4 d6 d4 Nf6 Nc3 g6'],
  ['Defesa Moderna', 'Modern Defense', 'e4 g6'],
  ['Defesa Nimzowitsch', 'Nimzowitsch Defense', 'e4 Nc6'],
  ['Defesa Owen', "Owen's Defense", 'e4 b6'],

  ['Jogo Fechado', 'Closed Game', 'd4 d5'],
  ['Gambito da Dama', "Queen's Gambit", 'd4 d5 c4'],
  ['Gambito da Dama Aceito', "Queen's Gambit Accepted", 'd4 d5 c4 dxc4'],
  ['Gambito da Dama Recusado', "Queen's Gambit Declined", 'd4 d5 c4 e6'],
  ['GDR: Variante das Trocas', 'QGD: Exchange Variation', 'd4 d5 c4 e6 Nc3 Nf6 cxd5 exd5'],
  ['GDR: Defesa Ortodoxa', 'QGD: Orthodox Defense', 'd4 d5 c4 e6 Nc3 Nf6 Bg5 Be7'],
  ['Defesa Tarrasch', 'Tarrasch Defense', 'd4 d5 c4 e6 Nc3 c5'],
  ['Defesa Eslava', 'Slav Defense', 'd4 d5 c4 c6'],
  ['Defesa Semi-Eslava', 'Semi-Slav Defense', 'd4 d5 c4 c6 Nf3 Nf6 Nc3 e6'],
  ['Contragambito Albin', 'Albin Countergambit', 'd4 d5 c4 e5'],
  ['Defesa Chigorin', 'Chigorin Defense', 'd4 d5 c4 Nc6'],
  ['Sistema Londres', 'London System', 'd4 d5 Bf4'],
  ['Sistema Londres', 'London System', 'd4 Nf6 Bf4'],
  ['Sistema Londres', 'London System', 'd4 d5 Nf3 Nf6 Bf4'],
  ['Sistema Colle', 'Colle System', 'd4 d5 Nf3 Nf6 e3'],
  ['Sistema Jobava-Londres', 'Jobava London System', 'd4 d5 Nc3 Nf6 Bf4'],
  ['Ataque Veresov', 'Veresov Attack', 'd4 d5 Nc3 Nf6 Bg5'],
  ['Gambito Blackmar-Diemer', 'Blackmar-Diemer Gambit', 'd4 d5 e4'],
  ['Gambito Englund', 'Englund Gambit', 'd4 e5'],
  ['Ataque Trompowsky', 'Trompowsky Attack', 'd4 Nf6 Bg5'],
  ['Ataque Torre', 'Torre Attack', 'd4 Nf6 Nf3 e6 Bg5'],

  ['Defesa Índia', 'Indian Defense', 'd4 Nf6'],
  ['Defesa Índia do Rei', "King's Indian Defense", 'd4 Nf6 c4 g6 Nc3 Bg7'],
  ['Índia do Rei: Variante Clássica', "King's Indian: Classical Variation", 'd4 Nf6 c4 g6 Nc3 Bg7 e4 d6 Nf3 O-O Be2 e5'],
  ['Índia do Rei: Variante Sämisch', "King's Indian: Sämisch Variation", 'd4 Nf6 c4 g6 Nc3 Bg7 e4 d6 f3'],
  ['Defesa Grünfeld', 'Grünfeld Defense', 'd4 Nf6 c4 g6 Nc3 d5'],
  ['Defesa Nimzo-Índia', 'Nimzo-Indian Defense', 'd4 Nf6 c4 e6 Nc3 Bb4'],
  ['Defesa Índia da Dama', "Queen's Indian Defense", 'd4 Nf6 c4 e6 Nf3 b6'],
  ['Defesa Bogo-Índia', 'Bogo-Indian Defense', 'd4 Nf6 c4 e6 Nf3 Bb4+'],
  ['Abertura Catalã', 'Catalan Opening', 'd4 Nf6 c4 e6 g3'],
  ['Defesa Benoni', 'Benoni Defense', 'd4 Nf6 c4 c5'],
  ['Benoni Moderna', 'Modern Benoni', 'd4 Nf6 c4 c5 d5 e6'],
  ['Gambito Benko', 'Benko Gambit', 'd4 Nf6 c4 c5 d5 b5'],
  ['Gambito Budapeste', 'Budapest Gambit', 'd4 Nf6 c4 e5'],
  ['Defesa Índia Antiga', 'Old Indian Defense', 'd4 Nf6 c4 d6'],
  ['Defesa Holandesa', 'Dutch Defense', 'd4 f5'],
  ['Holandesa: Leningrado', 'Dutch: Leningrad Variation', 'd4 f5 g3 Nf6 Bg2 g6'],
  ['Holandesa: Stonewall', 'Dutch: Stonewall Variation', 'd4 f5 c4 Nf6 g3 e6 Bg2 d5'],
  ['Defesa Inglesa', 'English Defense', 'd4 e6 c4 b6'],

  ['Inglesa: Siciliana Invertida', 'English: Reversed Sicilian', 'c4 e5'],
  ['Inglesa: Variante Simétrica', 'English: Symmetrical Variation', 'c4 c5'],
  ['Inglesa: Anglo-Índia', 'English: Anglo-Indian Defense', 'c4 Nf6'],
];

export interface Opening {
  name: Text;
  /** lances em SAN */
  moves: string[];
}

/** Chave de uma posição: peças, quem joga e direitos de roque. Ignora contadores, para transposições caírem juntas. */
export function positionKey(fen: string): string {
  return fen.split(' ').slice(0, 3).join(' ');
}

interface Book {
  /** posição -> abertura com nome (a linha mais longa que chega ali) */
  named: Map<string, Opening>;
  /** todas as posições que aparecem em alguma linha da tabela */
  known: Set<string>;
}

let book: Book | null = null;

function build(): Book {
  const named = new Map<string, Opening>();
  const known = new Set<string>();
  for (const [pt, en, line] of TABLE) {
    const moves = line.split(' ');
    const chess = new Chess();
    for (const san of moves) {
      chess.move(san);
      known.add(positionKey(chess.fen()));
    }
    const key = positionKey(chess.fen());
    const previous = named.get(key);
    if (!previous || previous.moves.length <= moves.length) named.set(key, { name: { pt, en }, moves });
  }
  return { named, known };
}

export const openingBook = (): Book => (book ??= build());

/** Todas as aberturas da tabela (para testes e para a lista de aberturas). */
export const allOpenings = (): Opening[] => TABLE.map(([pt, en, line]) => ({ name: { pt, en }, moves: line.split(' ') }));

/**
 * Dá nome à abertura de uma partida: a última posição com nome pela qual a partida passou.
 * `fens` são as posições depois de cada lance.
 */
export function identifyOpening(fens: readonly string[]): { opening: Opening; ply: number } | null {
  const { named } = openingBook();
  let found: { opening: Opening; ply: number } | null = null;
  for (let i = 0; i < Math.min(fens.length, 30); i++) {
    const opening = named.get(positionKey(fens[i]));
    if (opening) found = { opening, ply: i + 1 };
  }
  return found;
}

/** Quantos lances do começo da partida seguem alguma linha conhecida. */
export function bookPlies(fens: readonly string[]): number {
  const { known } = openingBook();
  let plies = 0;
  for (let i = 0; i < Math.min(fens.length, 30); i++) {
    if (!known.has(positionKey(fens[i]))) break;
    plies = i + 1;
  }
  return plies;
}
