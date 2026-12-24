// O "cérebro" dos bots: como um bot escolhe o lance a partir do que o motor enxerga.
// Este arquivo não importa nada de propósito: o app e as ferramentas de calibração (Node) usam o mesmo código.
//
// A ideia: um humano de certo nível enxerga a posição até uma certa profundidade (curta), e entre os lances
// que parecem bons escolhe com alguma folga. O bot faz igual: o motor avalia todos os lances numa busca rasa
// (o que o bot "vê") e o lance sai por sorteio, com peso maior para os que parecem melhores. A profundidade e a
// folga de cada faixa de rating foram ajustadas para reproduzir os erros de humanos reais daquela faixa.

export type Phase = 'open' | 'mid' | 'end';

/** Um lance e a avaliação que a busca rasa deu a ele, do ponto de vista de quem joga. */
export interface Candidate {
  move: string;
  cp?: number;
  mate?: number;
}

export interface BotParams {
  /** profundidade da busca; fracionária: 2.3 quer dizer 2 na maior parte dos lances e 3 em 30% deles */
  depth: number;
  /** folga na escolha, em pontos de chance de vitória, por fase da partida (maior = erra mais) */
  temp: Record<Phase, number>;
}

/** Uma linha da tabela de ajuste: os parâmetros medidos para um rating (blitz do Lichess). */
export interface FitRow extends BotParams {
  lichess: number;
}

const MATE_CP = 10000;

/** Chance de vitória (0 a 100) para uma avaliação em centésimos de peão. Mesma fórmula da análise. */
export const winPercent = (cp: number): number => 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * Math.max(-MATE_CP, Math.min(MATE_CP, cp)))) - 1);

export const candidateCp = (candidate: Candidate): number =>
  candidate.mate !== undefined ? Math.sign(candidate.mate || 1) * (MATE_CP - Math.abs(candidate.mate) * 10) : (candidate.cp ?? 0);

export const candidateWin = (candidate: Candidate): number => winPercent(candidateCp(candidate));

const VALUE: Record<string, number> = { p: 1, n: 3, b: 3, r: 5, q: 9 };

/** Fase da partida, pela mesma regra usada para medir os humanos: material total e número do lance. */
export function phaseOfFen(fen: string): Phase {
  const [board, turn, , , , fullmove] = fen.split(' ');
  let material = 0;
  for (const char of board) material += VALUE[char.toLowerCase()] ?? 0;
  if (material <= 26) return 'end';
  const ply = (Number(fullmove ?? 1) - 1) * 2 + (turn === 'b' ? 1 : 0) + 1;
  return ply <= 20 && material >= 70 ? 'open' : 'mid';
}

export function pickDepth(depth: number, random: () => number): number {
  const base = Math.floor(depth);
  return Math.max(1, random() < depth - base ? base + 1 : base);
}

/** Daqui para cima a partida está ganha, e a chance de vitória já não separa um lance do outro. */
const WINNING = 400;
const CEILING = 2500;
/** Pontos por centésimo de peão acima de WINNING: a inclinação que a curva tinha ali. */
const SLOPE = 0.06;

/**
 * O valor de um lance em pontos. Até a vantagem de WINNING é a chance de vitória. Daí em diante a curva fica plana
 * (dama a mais ou torre a mais, tudo vale 99%) e o bot andaria ao acaso: por isso o valor segue subindo com o material,
 * e mate à vista vale mais quanto mais curto.
 */
export function moveValue(candidate: Candidate): number {
  const cp = candidateCp(candidate);
  if (cp <= WINNING) return winPercent(cp);
  const value = winPercent(WINNING) + (Math.min(cp, CEILING) - WINNING) * SLOPE;
  return candidate.mate !== undefined ? value + Math.max(0, 45 - 15 * (candidate.mate - 1)) : value;
}

/** Virar torre, bispo ou cavalo só passa quando é bem melhor do que virar dama. */
function withoutOddPromotions(candidates: readonly Candidate[]): readonly Candidate[] {
  const queens = new Map(candidates.filter(({ move }) => move[4] === 'q').map((item) => [item.move.slice(0, 4), moveValue(item)]));
  if (queens.size === 0) return candidates;
  return candidates.filter((item) => !item.move[4] || item.move[4] === 'q' || moveValue(item) >= (queens.get(item.move.slice(0, 4)) ?? -Infinity) + 5);
}

/**
 * Sorteia o lance. O peso de cada um é exp((valor - melhor valor) / folga), com o valor em pontos de chance de vitória.
 * `bias` soma um gosto pessoal a cada lance (a personalidade do bot), nos mesmos pontos.
 */
export function chooseMove(all: readonly Candidate[], temp: number, random: () => number, bias?: (move: string) => number): string | null {
  if (all.length === 0) return null;
  const candidates = withoutOddPromotions(all);
  const values = candidates.map((candidate) => moveValue(candidate) + (bias ? bias(candidate.move) : 0));
  let best = 0;
  for (let i = 1; i < values.length; i++) if (values[i] > values[best]) best = i;
  if (temp <= 0.01) return candidates[best].move;
  const weights = values.map((value) => Math.exp((value - values[best]) / temp));
  let roll = random() * weights.reduce((sum, weight) => sum + weight, 0);
  for (let i = 0; i < weights.length; i++) {
    roll -= weights[i];
    if (roll < 0) return candidates[i].move;
  }
  return candidates[best].move;
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

type Shares = Array<[rating: number, share: number]>;
/** O valor de uma tabela por rating, interpolando entre as linhas. */
function shareAt(table: Shares, rating: number): number {
  if (rating <= table[0][0]) return table[0][1];
  const upper = table.findIndex(([at]) => at >= rating);
  if (upper === -1) return table[table.length - 1][1];
  const [a, b] = [table[upper - 1], table[upper]];
  return lerp(a[1], b[1], (rating - a[0]) / (b[0] - a[0]));
}

/** Com que frequência alguém de cada rating (Chess.com) acerta o próximo passo de um mate contra o rei sozinho. */
const TECHNIQUE: Record<'heavy' | 'rook' | 'minor', Shares> = {
  heavy: [[200, 0.1], [400, 0.25], [700, 0.55], [1000, 0.85], [1300, 0.96], [1600, 1]],
  rook: [[400, 0], [700, 0.1], [1000, 0.35], [1300, 0.85], [1600, 0.95], [1900, 1]],
  minor: [[1300, 0], [1600, 0.35], [2000, 0.8], [2300, 1]],
};

/**
 * Do outro lado só sobrou o rei? Então é hora da técnica, que não se acha olhando poucos lances à frente:
 * a pessoa sabe ou não sabe. Devolve a chance de saber o próximo passo, ou null se a posição não é dessas.
 */
export function techniqueIn(fen: string, rating: number): number | null {
  const [board, turn] = fen.split(' ');
  const letters = board.replace(/[^a-zA-Z]/g, '');
  const own = [...letters].filter((char) => (char === char.toUpperCase()) === (turn === 'w')).map((char) => char.toLowerCase()).filter((char) => char !== 'k');
  if (letters.length - own.length !== 2 || own.length === 0) return null;
  const count = (piece: string) => own.filter((char) => char === piece).length;
  const kind = count('q') > 0 || count('r') > 1 || count('p') > 0 ? 'heavy' : count('r') > 0 ? 'rook' : 'minor';
  return shareAt(TECHNIQUE[kind], rating);
}

/**
 * Com que frequência alguém de cada rating (Chess.com) enxerga um mate em 1 que está no tabuleiro.
 * É uma estimativa, não uma medida: sem ela todos os bots, do mais fraco ao mais forte, acertavam o mesmo tanto.
 */
const SEES_MATE: Shares = [[200, 0.35], [400, 0.5], [700, 0.7], [1000, 0.85], [1300, 0.93], [1600, 0.98], [2000, 1]];
export const seesMate = (rating: number): number => shareAt(SEES_MATE, rating);

/** Profundidade que basta para achar o mate básico. Com três ou quatro peças no tabuleiro é instantâneo. */
const TECHNIQUE_DEPTH = 18;

export interface Decision {
  fen: string;
  /** rating do bot no Chess.com, que decide a técnica de final */
  rating: number;
  params: BotParams;
  /** todos os lances legais, com a posição a que cada um leva */
  legal: ReadonlyArray<{ uci: string; after: string }>;
  /** as posições por que a partida já passou */
  history: readonly string[];
  random: () => number;
  bias?: (uci: string) => number;
  /** no apuro de tempo a pessoa vê menos e erra mais */
  rushed?: boolean;
}

/** Só tabuleiro, vez, roque e en passant, como na regra da repetição. */
const place = (fen: string) => fen.split(' ').slice(0, 4).join(' ');

/** O lance de um bot: o app e o torneio de calibração passam os dois por aqui. */
export async function decide<L extends Candidate>(
  { fen, rating, params, legal, history, random, bias, rushed = false }: Decision,
  search: (depth: number, multipv: number) => Promise<readonly L[] | null>,
): Promise<{ uci: string; lines: readonly L[] } | null> {
  const seen = new Map<string, number>();
  for (const past of history) seen.set(place(past), (seen.get(place(past)) ?? 0) + 1);
  const visits = new Map(legal.map(({ uci, after }) => [uci, seen.get(place(after)) ?? 0]));

  const technique = techniqueIn(fen, rating);
  const knows = technique !== null && random() < technique;
  if (knows) {
    const lines = await search(TECHNIQUE_DEPTH, Math.min(legal.length, 3));
    if (!lines || lines.length === 0) return null;
    const next = lines.find((line) => (visits.get(line.move) ?? 0) === 0 && candidateCp(line) > WINNING) ?? lines[0];
    return { uci: next.move, lines };
  }

  const depth = Math.max(1, pickDepth(params.depth, random) - (rushed ? 1 : 0));
  const lines = await search(depth, Math.min(legal.length, 80));
  if (!lines || lines.length === 0) return null;
  // Quem está ganhando não fica indo e voltando: repetir a posição é dar o empate.
  const winning = candidateCp(lines[0]) > WINNING;
  const taste = (uci: string) => (bias?.(uci) ?? 0) - (winning ? 15 * (visits.get(uci) ?? 0) : 0);
  // Sem a técnica a pessoa só enxerga o mate que está na cara: o resto parece tudo igualmente ganho, e ela anda sem rumo.
  const seenAs: readonly Candidate[] = technique === null ? lines : lines.map((line) => (line.mate === 1 ? line : { move: line.move, cp: Math.min(candidateCp(line), WINNING) }));
  // Mate em 1 que passou despercebido: escolhe entre os outros lances.
  const others = seenAs.filter((line) => line.mate !== 1);
  const missed = others.length > 0 && others.length < seenAs.length && random() >= seesMate(rating);
  const uci = chooseMove(missed ? others : seenAs, params.temp[phaseOfFen(fen)] * (rushed ? 1.3 : 1), random, taste);
  return uci ? { uci, lines } : null;
}

/** Parâmetros para um rating qualquer, interpolando entre as faixas medidas. */
export function paramsFor(lichess: number, table: readonly FitRow[]): BotParams {
  const rows = [...table].sort((a, b) => a.lichess - b.lichess);
  const first = rows[0];
  const last = rows[rows.length - 1];
  if (lichess <= first.lichess) {
    // Abaixo da faixa mais fraca medida: mesma visão, mais folga (cerca de 12% a mais a cada 100 pontos).
    const factor = 1.12 ** ((first.lichess - lichess) / 100);
    return { depth: Math.max(1, first.depth - (first.lichess - lichess) / 400), temp: scale(first.temp, factor) };
  }
  if (lichess >= last.lichess) {
    // Acima da mais forte: enxerga mais longe e escolhe com menos folga.
    const extra = (lichess - last.lichess) / 100;
    return { depth: last.depth + extra * 0.8, temp: scale(last.temp, 0.8 ** extra) };
  }
  const upper = rows.findIndex((row) => row.lichess >= lichess);
  const a = rows[upper - 1];
  const b = rows[upper];
  const t = (lichess - a.lichess) / (b.lichess - a.lichess);
  return {
    depth: lerp(a.depth, b.depth, t),
    temp: { open: lerp(a.temp.open, b.temp.open, t), mid: lerp(a.temp.mid, b.temp.mid, t), end: lerp(a.temp.end, b.temp.end, t) },
  };
}

const scale = (temp: Record<Phase, number>, factor: number): Record<Phase, number> => ({
  open: temp.open * factor,
  mid: temp.mid * factor,
  end: temp.end * factor,
});

/**
 * Conversão aproximada entre o blitz do Chess.com e o blitz do Lichess (os números do Lichess são mais altos,
 * e a diferença encolhe conforme o rating sobe). É uma tabela de referência, não uma medida nossa.
 */
const SITES: Array<[chesscom: number, lichess: number]> = [
  [400, 800],
  [600, 1000],
  [800, 1165],
  [1000, 1300],
  [1200, 1450],
  [1400, 1600],
  [1600, 1765],
  [1800, 1930],
  [2000, 2100],
  [2200, 2270],
  [2400, 2440],
];

function convert(value: number, from: 0 | 1): number {
  const to = from === 0 ? 1 : 0;
  const first = SITES[0];
  const last = SITES[SITES.length - 1];
  if (value <= first[from]) return first[to] - (first[from] - value);
  if (value >= last[from]) return last[to] + (value - last[from]);
  const upper = SITES.findIndex((row) => row[from] >= value);
  const a = SITES[upper - 1];
  const b = SITES[upper];
  return lerp(a[to], b[to], (value - a[from]) / (b[from] - a[from]));
}

export const chesscomToLichess = (rating: number): number => convert(rating, 0);
export const lichessToChesscom = (rating: number): number => convert(rating, 1);

/** Um ponto da escala medida no torneio entre bots: o ajuste (faixa imitada) e quanto ele vale de fato. */
export interface ScalePoint {
  skill: number;
  elo: number;
}

/** O caminho inverso de `skillFor`: quanto vale na escala do Lichess um bot com este ajuste. */
export const eloFor = (skill: number, scale: readonly ScalePoint[]): number => skillFor(skill, scale.map(({ skill: at, elo }) => ({ skill: elo, elo: at })));

/** O ajuste que faz um bot valer `target` na escala do Lichess. Fora da faixa medida, segue a inclinação das pontas. */
export function skillFor(target: number, scale: readonly ScalePoint[]): number {
  if (scale.length < 2) return target;
  let i = scale.findIndex((point) => point.elo >= target);
  if (i === -1) i = scale.length - 1;
  if (i === 0) i = 1;
  const a = scale[i - 1];
  const b = scale[i];
  return lerp(a.skill, b.skill, (target - a.elo) / (b.elo - a.elo));
}
