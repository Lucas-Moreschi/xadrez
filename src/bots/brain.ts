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

/**
 * Sorteia o lance. O peso de cada um é exp((valor - melhor valor) / folga), com o valor em pontos de chance de vitória.
 * `bias` soma um gosto pessoal a cada lance (a personalidade do bot), nos mesmos pontos.
 */
export function chooseMove(candidates: readonly Candidate[], temp: number, random: () => number, bias?: (move: string) => number): string | null {
  if (candidates.length === 0) return null;
  const values = candidates.map((candidate) => candidateWin(candidate) + (bias ? bias(candidate.move) : 0));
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
