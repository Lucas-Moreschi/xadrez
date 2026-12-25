// Narração das lições: que gravação corresponde a cada texto e que casas acendem enquanto ela toca.

/** Divide em frases. "1. [e4]" é número de lance, não fim de frase. */
export const sentencesOf = (text: string): string[] => text.split(/(?<=[.!?])\s+(?!(?<=\d\.\s+)\[)/);

/** Nome da gravação de um texto. Muda junto com o texto: frase editada fica sem voz até ser regravada, nunca com a voz errada. */
export function clipKey(text: string): string {
  let a = 0xdeadbeef;
  let b = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    a = Math.imul(a ^ code, 2654435761);
    b = Math.imul(b ^ code, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36).padStart(11, '0');
}

/** O que se sabe de uma gravação: segundo em que cada frase começa (null: não deu para medir), duração e o movimento da boca (mouth.ts). */
export interface Clip {
  t: (number | null)[];
  d: number;
  m?: string;
}

/** O tabuleiro enquanto a voz fala. */
export interface Scene {
  fen?: string;
  /** casas destacadas pelo passo */
  squares?: readonly string[];
  /** lado da pessoa: de quem são "o seu cavalo" e "a sua torre" */
  side: 'w' | 'b';
}

export interface Cue {
  at: number;
  squares: string[];
}

const FILES = [...'abcdefgh'];
const RANKS = [...'12345678'];
const file = (name: string) => RANKS.map((rank) => name + rank);
const rank = (name: string | number) => FILES.map((letter) => letter + name);
const ALL = FILES.flatMap(file);
const isDark = (square: string) => (FILES.indexOf(square[0]) + Number(square[1])) % 2 === 1;

/** As casas de uma ponta à outra; se não estão na mesma linha (salto de cavalo), só as duas pontas. */
function between(from: string, to: string): string[] {
  const dx = FILES.indexOf(to[0]) - FILES.indexOf(from[0]);
  const dy = Number(to[1]) - Number(from[1]);
  if (dx !== 0 && dy !== 0 && Math.abs(dx) !== Math.abs(dy)) return [from, to];
  const steps = Math.max(Math.abs(dx), Math.abs(dy));
  return Array.from({ length: steps + 1 }, (_, i) => FILES[FILES.indexOf(from[0]) + Math.sign(dx) * i] + (Number(from[1]) + Math.sign(dy) * i));
}

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR';
const PIECES: Record<string, string> = { torre: 'r', cavalo: 'n', bispo: 'b', dama: 'q', rei: 'k', peão: 'p', peões: 'p' };

function piecesAt(fen: string | undefined, kinds: string, side?: 'w' | 'b'): string[] {
  const found: string[] = [];
  (fen?.split(' ')[0] ?? '').split('/').forEach((row, y) => {
    let x = 0;
    for (const char of row) {
      if (/\d/.test(char)) {
        x += Number(char);
        continue;
      }
      const owner = char === char.toLowerCase() ? 'b' : 'w';
      if (kinds.includes(char.toLowerCase()) && (!side || side === owner)) found.push(FILES[x] + (8 - y));
      x++;
    }
  });
  return found;
}

type Kind = 'line' | 'square' | 'group';
interface Rule {
  find: RegExp;
  /** uma lista por batida: "a, b, c" acende três colunas, uma depois da outra */
  light: (match: RegExpMatchArray, scene: Scene) => string[][];
  kind?: Kind;
  /** segundos entre as batidas */
  beat?: number;
  /** cada batida apaga a anterior */
  alone?: boolean;
}

/** Do mais específico para o mais solto: um trecho já lido por uma regra não passa pela seguinte. */
const RULES: Rule[] = [
  { find: /\b([a-h][1-8])(?: até|,? ao?) ([a-h][1-8])\b/g, light: (m) => between(m[1], m[2]).map((s) => [s]), beat: 0.11 },
  // "coluna e" também é "coluna, e...": essas duas letras só valem quando a frase não segue por elas
  { find: /\bcolunas? (?:([bcdf-h])\b|([ae])(?=[.,:;!?]|$| e | também| onde| capturando))/gi, light: (m) => file((m[1] ?? m[2]).toLowerCase()).map((s) => [s]), beat: 0.08, kind: 'line' },
  { find: /\bfileiras? ([1-8])\b/gi, light: (m) => rank(m[1]).map((s) => [s]), beat: 0.08, kind: 'line' },
  { find: /letra, de a até h/g, light: () => FILES.map(file), beat: 0.33, alone: true },
  { find: /número, de 1 até 8/g, light: () => RANKS.map(rank), beat: 0.33, alone: true },
  { find: /vão de baixo para cima/g, light: () => FILES.map(file), beat: 0.17, alone: true },
  { find: /vão de um lado ao outro/g, light: () => RANKS.map(rank), beat: 0.17, alone: true },
  { find: /\ba, b, c\b/g, light: () => ['a', 'b', 'c'].map(file), beat: 0.42, alone: true },
  { find: /casas é clara/g, light: () => [ALL.filter((s) => !isDark(s))] },
  { find: /metade é escura/g, light: () => [ALL.filter(isDark)] },
  { find: /parte de baixo do tabuleiro/g, light: () => [[...rank(1), ...rank(2)]] },
  { find: /pretas na parte de cima/g, light: () => [[...rank(7), ...rank(8)]] },
  { find: /fileira de trás/gi, light: () => [[...rank(1), ...rank(8)]] },
  { find: /fileira da frente/g, light: () => [[...rank(2), ...rank(7)]] },
  { find: /casa destacada/g, light: (_, scene) => [[...(scene.squares ?? [])]] },
  { find: /peças (branc|pret)as/g, light: (m, scene) => [piecesAt(scene.fen, 'kqrbnp', m[1] === 'branc' ? 'w' : 'b')] },
  {
    find: /(?<![\p{L}])((?:seu|sua)s? )?(torre|cavalo|bispo|dama|rei|peão|peões)(s?)(?: (branc|pret)[ao]s?)?(?![\p{L}])(?! (?:de|em) [a-h][1-8])/gu,
    light: (m, scene) => {
      const side = m[4] ? (m[4] === 'branc' ? 'w' : 'b') : m[1] ? scene.side : undefined;
      const found = piecesAt(scene.fen, PIECES[m[2]], side);
      // "a torre" com duas no tabuleiro, ou "os peões" com os dois lados: não dá para saber de quais se fala, então nada acende.
      if (!m[3] && m[2] !== 'peões') return found.length === 1 ? [found] : [];
      const kind = PIECES[m[2]];
      const mixed = !side && kind !== 'k' && !scene.fen?.startsWith(START) && piecesAt(scene.fen, kind, 'w').length > 0 && piecesAt(scene.fen, kind, 'b').length > 0;
      return mixed ? [] : [found];
    },
  },
  { find: /\[[^\]]*?([a-h][1-8])[^\]]*\]/g, light: (m) => [[m[1]]], kind: 'square' },
  { find: /\b[a-h][1-8]\b/g, light: (m) => [[m[0]]], kind: 'square' },
];

/** Tamanho falado: "c6" são duas letras no papel e "cê seis" na boca. */
const weight = (text: string) =>
  text
    .replace(/\[([^\]]+)\]/g, (_, san: string) => 'x'.repeat(8 + (/^[A-Z]/.test(san) ? 6 : 0) + (san.includes('x') ? 11 : 0) + (san.includes('#') ? 12 : 0)))
    .replace(/\b[a-h][1-8]\b/g, 'xxxxxxxx')
    .replace(/\b\d+\b/g, 'xxxxxx').length;

/** Pausa que a gravação tem entre uma frase e outra. */
const PAUSE = 0.95;

/** As casas que acendem ao longo da fala. Cada item vale até o próximo; lista vazia apaga tudo. */
export function cuesOf(text: string, clip: Clip, scene: Scene): Cue[] {
  const sentences = sentencesOf(text);
  const total = weight(text);
  let spoken = 0;
  const starts = sentences.map((sentence, i) => {
    const at = clip.t[i] ?? (spoken / total) * clip.d;
    spoken += weight(sentence) + 1;
    return at;
  });
  return sentences.flatMap((sentence, i) => {
    const start = starts[i];
    const end = i + 1 < sentences.length ? starts[i + 1] - (clip.t[i + 1] != null ? PAUSE : 0) : clip.d;
    const taken: [number, number][] = [];
    const beats: { at: number; order: number; squares: string[]; kind: Kind; first: boolean; alone?: boolean }[] = [];
    for (const { find, light, kind = 'group', beat = 0, alone } of RULES) {
      for (const match of sentence.matchAll(find)) {
        const from = match.index;
        const to = from + match[0].length;
        if (taken.some(([a, b]) => from < b && to > a)) continue;
        taken.push([from, to]);
        const at = Math.max(start, start + (weight(sentence.slice(0, from)) / weight(sentence)) * (end - start) - 0.1);
        light(match, scene).forEach((squares, n) => {
          if (squares.length > 0) beats.push({ at: at + n * beat, order: from + n / 100, squares, kind, first: n === 0, alone });
        });
      }
    }
    beats.sort((a, b) => a.order - b.order);
    const cues: Cue[] = [{ at: start, squares: [] }];
    let before: Kind | undefined;
    for (const { at, squares, kind, first, alone } of beats) {
      const last = cues[cues.length - 1];
      // Uma coisa por vez: só casas citadas em seguida ("d4, e4 e f4") e colunas citadas juntas vão se somando.
      const fresh = alone || (first && (kind === 'group' || kind !== before));
      cues.push({ at: Math.max(at, last.at), squares: fresh ? squares : [...new Set([...last.squares, ...squares])] });
      before = kind;
    }
    return cues;
  });
}
