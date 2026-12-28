import { Chess, type Square } from 'chess.js';
import type { Side } from '../chess/clock';
import { uciToMove } from '../chess/game';
import { bookPlies, identifyOpening, type Opening } from '../chess/openings';
import { uciOf, type ParsedGame, type ParsedMove } from '../chess/pgn';
import { PIECE_VALUE, threatsTo } from '../chess/exchange';
import { explainMove } from './explain';
import { isCombination, isSacrifice, looksLosing } from './sacrifice';
import { moveAccuracy, winFor, type PositionEval } from './score';

export type MoveClass =
  | 'brilliant'
  | 'great'
  | 'best'
  | 'excellent'
  | 'good'
  | 'book'
  | 'inaccuracy'
  | 'miss'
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
  'miss',
  'mistake',
  'blunder',
];

/** As classes que valem treinar de novo e pular de uma em uma na revisão. */
export const isError = (kind: MoveClass): boolean => kind === 'miss' || kind === 'mistake' || kind === 'blunder';

/** Lance que pede uma parada na revisão: os fortes e os erros dos dois lados, e a imprecisão só de quem está revendo. */
export const isMoment = (move: { class: MoveClass; side: Side }, mine?: Side): boolean =>
  isError(move.class) || move.class === 'brilliant' || move.class === 'great' || (move.class === 'inaccuracy' && move.side === mine);

/** Sinal de anotação tradicional de cada classe ("??" para erro grave, "!" para lance forte). */
export const CLASS_GLYPH: Partial<Record<MoveClass, string>> = {
  brilliant: '!!',
  great: '!',
  inaccuracy: '?!',
  miss: '✗',
  mistake: '?',
  blunder: '??',
};

/** Muda quando as regras de classificação mudam: contagens guardadas com número menor são refeitas. */
export const REVIEW_RULES = 4;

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
  /** null quando o lado não fez nenhum lance */
  accuracy: number | null;
  counts: Record<MoveClass, number>;
  phases: Record<Phase, { accuracy: number | null; moves: number }>;
}

export interface GameReview {
  moves: MoveReview[];
  /** as avaliações da análise, com o empate por repetição ou por 50 lances já valendo zero */
  positions: PositionEval[];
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

/** Explicações em que o lance perdeu algo próprio: aí é erro, e não só chance perdida. */
const GAVE_AWAY = new Set(['enPrise', 'enPriseTrade', 'badTrade', 'ignored', 'undefended', 'nowTaken', 'fork', 'thenLoses', 'losesMaterial', 'promotes', 'allowsMate1', 'allowsMate', 'stalemate']);

/** Lance que não teve escolha: dama nova, saída de xeque, posição repetida ou quase sem opções. */
const forced = (chess: Chess, move: ParsedMove, repeated: boolean): boolean => repeated || move.promotion === 'q' || chess.inCheck() || chess.moves().length <= 3;

/** Lance que qualquer um acharia: captura ou fuga de peça atacada. */
const obvious = (chess: Chess, move: ParsedMove): boolean => chess.get(move.to as Square) !== undefined || threatsTo(chess, chess.turn()).has(move.from as Square);

/** O único lance que segura a posição, e que não era óbvio. Captura também conta, se à primeira vista ela perde material. */
function onlyMove(chess: Chess, move: ParsedMove, repeated: boolean, edge: number): boolean {
  if (edge < ONLY_MOVE_RISKY || forced(chess, move, repeated)) return false;
  return (edge >= ONLY_MOVE && !obvious(chess, move)) || looksLosing(chess.fen(), move.from, move.to, move.promotion);
}

/** Só tabuleiro, vez, roque e en passant: o que conta para dizer que uma posição se repetiu. */
const samePosition = (fen: string) => fen.split(' ').slice(0, 4).join(' ');

/**
 * As avaliações de uma partida. O motor olha cada posição isolada e não sabe que ela se repetiu:
 * se a partida acabou na terceira repetição ou nos 50 lances, a posição final vale empate.
 */
function settle(parsed: ParsedGame, positions: readonly PositionEval[]): PositionEval[] {
  const last = parsed.moves.length;
  const out = [...positions];
  if (last === 0 || !out[last] || out[last].mate === 0) return out;
  const fen = parsed.moves[last - 1].fen;
  const seen = [parsed.startFen, ...parsed.moves.map((move) => move.fen)].filter((item) => samePosition(item) === samePosition(fen)).length;
  if (seen >= 3 || Number(fen.split(' ')[4]) >= 100) out[last] = { cp: 0 };
  return out;
}

/** Quanto o lance precisa ser melhor que a segunda opção, em pontos de chance de vitória, para o sacrifício ter feito diferença. */
const SACRIFICE_EDGE = 3;
/** Se até a outra opção já ganhava com esta folga, o sacrifício foi só enfeite. */
const ALREADY_WON = 90;
/** Quanto o único bom lance precisa ser melhor que a segunda opção. Se ele parece perder material, basta menos: poucos o jogariam. */
const ONLY_MOVE = 12;
const ONLY_MOVE_RISKY = 8;

/** Junta os lances da partida com a análise do motor e classifica cada lance. */
export function reviewGame(parsed: ParsedGame, analysis: GameAnalysis): GameReview {
  const fens = parsed.moves.map((m) => m.fen);
  const standard = parsed.startFen === new Chess().fen();
  const theory = standard ? bookPlies(fens) : 0;
  const found = standard ? identifyOpening(fens) : null;
  const positions = settle(parsed, analysis.positions);
  const seen = new Set([samePosition(parsed.startFen)]);
  const moves: MoveReview[] = [];

  for (let i = 0; i < parsed.moves.length; i++) {
    const before = positions[i];
    const after = positions[i + 1];
    if (!before || !after) break;
    const move = parsed.moves[i];
    const fenBefore = i === 0 ? parsed.startFen : parsed.moves[i - 1].fen;
    const side: Side = fenBefore.split(' ')[1] === 'b' ? 'b' : 'w';
    const sign = side === 'w' ? 1 : -1;
    const uci = uciOf(move);
    const isBest = before.best === uci;
    const isMate = move.san.endsWith('#');
    const repeated = seen.has(samePosition(move.fen));
    seen.add(samePosition(move.fen));

    const winBefore = winFor(before.cp, side);
    const winAfter = winFor(after.cp, side);
    const drop = winBefore - winAfter;
    const loss = isBest || isMate ? 0 : Math.max(0, drop);
    let cls: MoveClass = isBest || isMate ? 'best' : classifyLoss(loss);

    let bestSan: string | undefined;
    const chess = new Chess(fenBefore);
    if (before.best) {
      try {
        bestSan = new Chess(fenBefore).move(uciToMove(before.best)).san;
      } catch {
        bestSan = undefined;
      }
    }

    // O que haveria sem este lance: a segunda opção do motor ou, se o lance não era o preferido dele, a primeira.
    const otherCp = isBest ? before.secondCp : before.cp;
    const winOther = otherCp === undefined ? null : winFor(otherCp, side);

    if (i < theory && loss < 5) {
      cls = 'book';
    } else if (
      // Brilhante: entrega uma peça por escolha, fica bem, e nenhum outro lance dava o mesmo.
      // Fora o melhor lance, só vale aquele que o motor subestimou: jogado, a avaliação subiu.
      !repeated &&
      winOther !== null &&
      drop < 5 &&
      winAfter >= 50 &&
      winOther <= ALREADY_WON &&
      winAfter - winOther >= SACRIFICE_EDGE &&
      // Ou põe à venda uma peça que estava a salvo, porque viu que o material volta em outra casa.
      (isSacrifice(fenBefore, move.from, move.to, move.promotion) || (isBest && isCombination(fenBefore, move.from, move.to, move.promotion)))
    ) {
      cls = 'brilliant';
    } else if (
      // Ótimo: ver onlyMove.
      isBest &&
      drop < 5 &&
      before.secondCp !== undefined &&
      winBefore >= 25 &&
      winBefore <= 97 &&
      onlyMove(chess, move, repeated, winBefore - winFor(before.secondCp, side))
    ) {
      cls = 'great';
    } else if (!isBest && !isMate) {
      const mateIn = before.mate !== undefined ? sign * before.mate : 0;
      const stillMate = after.mate !== undefined && sign * after.mate > 0;
      // Chance perdida: havia mate por perto e ele ficou para trás, sem estragar a posição.
      const missedMate = mateIn === 1 || (mateIn > 1 && !stillMate && (mateIn === 2 || loss >= 5));
      if (missedMate && winAfter >= 60) cls = 'miss';
      // Ou o adversário tinha acabado de errar e o lance devolveu o que ele deu, sem entregar nada próprio.
      else if (loss >= 10 && winAfter >= 45 && (moves.at(-1)?.loss ?? 0) >= 10) {
        const why = explainMove({ fenBefore, move: uci, before, after })?.kind;
        if (why && !GAVE_AWAY.has(why)) cls = 'miss';
      }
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
      accuracy: accuracyOf(own.map((m) => m.accuracy)),
      counts,
      phases: { open: phase('open'), mid: phase('mid'), end: phase('end') },
    };
  };

  return { moves, positions, w: summarize('w'), b: summarize('b'), opening: found?.opening ?? null };
}
