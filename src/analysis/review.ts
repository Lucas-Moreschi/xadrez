import { Chess } from 'chess.js';
import type { Side } from '../chess/clock';
import { uciToMove } from '../chess/game';
import { bookPlies, identifyOpening, type Opening } from '../chess/openings';
import type { ParsedGame } from '../chess/pgn';
import { isSacrifice, PIECE_VALUE } from './sacrifice';
import { moveAccuracy, winFor, type PositionEval } from './score';

export type MoveClass =
  | 'brilliant'
  | 'great'
  | 'best'
  | 'excellent'
  | 'good'
  | 'book'
  | 'inaccuracy'
  | 'mistake'
  | 'blunder';

export const MOVE_CLASSES: MoveClass[] = [
  'brilliant',
  'great',
  'best',
  'excellent',
  'good',
  'book',
  'inaccuracy',
  'mistake',
  'blunder',
];

/** Sinal de anotação tradicional de cada classe ("??" para erro grave, "!" para lance forte). */
export const CLASS_GLYPH: Partial<Record<MoveClass, string>> = {
  brilliant: '!!',
  great: '!',
  inaccuracy: '?!',
  mistake: '?',
  blunder: '??',
};

/** Muda quando as regras de classificação mudam: contagens guardadas com número menor são refeitas. */
export const REVIEW_RULES = 2;

export type Phase = 'open' | 'mid' | 'end';

/** Análise de uma partida: a avaliação do motor em cada posição, da inicial até a final. */
export interface GameAnalysis {
  gameId: string;
  depth: number;
  createdAt: number;
  /** positions[i] é a posição depois de i lances */
  positions: PositionEval[];
}

export interface MoveReview {
  /** 1 = primeiro lance das brancas */
  ply: number;
  side: Side;
  san: string;
  class: MoveClass;
  /** chance de vitória perdida com o lance, em pontos percentuais */
  loss: number;
  accuracy: number;
  phase: Phase;
  /** melhor lance na posição em que o lance foi jogado */
  bestSan?: string;
  bestUci?: string;
}

export interface SideSummary {
  accuracy: number;
  counts: Record<MoveClass, number>;
  phases: Record<Phase, { accuracy: number | null; moves: number }>;
}

export interface GameReview {
  moves: MoveReview[];
  w: SideSummary;
  b: SideSummary;
  opening: Opening | null;
}

function material(chess: Chess): { w: number; b: number } {
  const total = { w: 0, b: 0 };
  for (const row of chess.board()) for (const piece of row) if (piece) total[piece.color] += PIECE_VALUE[piece.type];
  return total;
}

/** Fase da partida pela quantidade de material no tabuleiro (78 no início). */
export function phaseOf(fen: string, ply: number): Phase {
  const m = material(new Chess(fen));
  const total = m.w + m.b;
  if (total <= 26) return 'end';
  if (ply <= 20 && total >= 70) return 'open';
  return 'mid';
}

export function classifyLoss(loss: number): MoveClass {
  if (loss < 2) return 'excellent';
  if (loss < 5) return 'good';
  if (loss < 10) return 'inaccuracy';
  if (loss < 20) return 'mistake';
  return 'blunder';
}

function average(values: number[]): number | null {
  return values.length ? values.reduce((a, b) => a + b, 0) / values.length : null;
}

/** Precisão de um conjunto de lances: meio caminho entre a média comum e a harmônica, que pesa mais os lances ruins. */
function accuracyOf(values: number[]): number | null {
  if (values.length === 0) return null;
  const mean = average(values)!;
  const harmonic = values.length / values.reduce((sum, v) => sum + 1 / Math.max(v, 1), 0);
  return (mean + harmonic) / 2;
}

/** Junta os lances da partida com a análise do motor e classifica cada lance. */
export function reviewGame(parsed: ParsedGame, analysis: GameAnalysis): GameReview {
  const fens = parsed.moves.map((m) => m.fen);
  const theory = parsed.startFen === new Chess().fen() ? bookPlies(fens) : 0;
  const found = parsed.startFen === new Chess().fen() ? identifyOpening(fens) : null;
  const moves: MoveReview[] = [];

  for (let i = 0; i < parsed.moves.length; i++) {
    const before = analysis.positions[i];
    const after = analysis.positions[i + 1];
    if (!before || !after) break;
    const move = parsed.moves[i];
    const fenBefore = i === 0 ? parsed.startFen : parsed.moves[i - 1].fen;
    const side: Side = fenBefore.split(' ')[1] === 'b' ? 'b' : 'w';
    const played = move.from + move.to;
    const isBest = before.best !== undefined && before.best.slice(0, 4) === played;

    const winBefore = winFor(before.cp, side);
    const winAfter = winFor(after.cp, side);
    const loss = isBest ? 0 : Math.max(0, winBefore - winAfter);
    let cls: MoveClass = isBest ? 'best' : classifyLoss(loss);

    let bestSan: string | undefined;
    const chess = new Chess(fenBefore);
    const previousTo = i > 0 ? parsed.moves[i - 1].to : null;
    const capture = chess.get(move.to as never) !== undefined && chess.get(move.to as never) !== null;
    const legalCount = chess.moves().length;
    if (before.best) {
      try {
        bestSan = new Chess(fenBefore).move(uciToMove(before.best)).san;
      } catch {
        bestSan = undefined;
      }
    }

    // Brilhante: entrega uma peça por escolha e continua bem, numa partida que não estava ganha de qualquer jeito.
    // O que se compara é a segunda melhor opção: se até ela ganhava fácil, o sacrifício não fez diferença.
    const otherCp = isBest ? before.secondCp : before.cp;
    if (loss < 2 && winAfter >= 50 && otherCp !== undefined && winFor(otherCp, side) <= 97 && isSacrifice(fenBefore, move.from, move.to)) {
      cls = 'brilliant';
    } else if (
      isBest &&
      before.secondCp !== undefined &&
      winBefore - winFor(before.secondCp, side) >= 12 &&
      winBefore >= 25 &&
      winBefore <= 97 &&
      !capture &&
      move.to !== previousTo &&
      legalCount > 3
    ) {
      // Único lance que segura a posição, e não era uma captura óbvia.
      cls = 'great';
    } else if (i < theory && loss < 5) {
      cls = 'book';
    }

    moves.push({
      ply: i + 1,
      side,
      san: move.san,
      class: cls,
      loss,
      accuracy: moveAccuracy(loss),
      phase: phaseOf(fenBefore, i + 1),
      bestSan,
      bestUci: before.best,
    });
  }

  const summarize = (side: Side): SideSummary => {
    const own = moves.filter((m) => m.side === side);
    const counts = Object.fromEntries(MOVE_CLASSES.map((c) => [c, 0])) as Record<MoveClass, number>;
    for (const m of own) counts[m.class]++;
    const phase = (p: Phase) => {
      const list = own.filter((m) => m.phase === p);
      return { accuracy: accuracyOf(list.map((m) => m.accuracy)), moves: list.length };
    };
    return {
      accuracy: accuracyOf(own.map((m) => m.accuracy)) ?? 0,
      counts,
      phases: { open: phase('open'), mid: phase('mid'), end: phase('end') },
    };
  };

  return { moves, w: summarize('w'), b: summarize('b'), opening: found?.opening ?? null };
}
