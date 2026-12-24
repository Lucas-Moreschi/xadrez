import { Chess } from 'chess.js';
import type { Side } from '../chess/clock';
import { positionKey, sanList } from '../explore/explorer';
import { INTERVALS } from '../learn/progress';
import type { SavedGame } from '../storage/games';
import type { Repertoire, RepertoireLine } from './repertoires';

const DAY = 24 * 60 * 60 * 1000;

export interface LineRecord {
  stage: number;
  due: number;
  runs: number;
}

export const recordKey = (repertoire: string, line: RepertoireLine) => `rep:${repertoire}:${line.moves.replace(/ /g, '_')}`;

/** Quando a linha volta. Repetir antes da hora não adianta nada: a memória ainda está fresca. */
export function nextLine(old: LineRecord | undefined, clean: boolean, now = Date.now()): LineRecord {
  const runs = (old?.runs ?? 0) + 1;
  if (!clean) return { stage: -1, due: now, runs };
  if (old && old.due > now) return { ...old, runs };
  const stage = Math.min((old?.stage ?? -1) + 1, INTERVALS.length - 1);
  // Um terço de dia a menos: quem treinou à noite pode rever na manhã do dia marcado.
  return { stage, due: now + INTERVALS[stage] * DAY - DAY / 3, runs };
}

/** Folga, em pontos de chance de vitória, para um lance contar como tão bom quanto o do repertório. */
export const AS_GOOD = 2;
export const asGood = (loss: number | null, repertoireLoss: number | null): boolean => loss !== null && repertoireLoss !== null && loss <= repertoireLoss + AS_GOOD;

type Tree = Map<string, Map<string, number>>;

/** Posição -> lances das linhas a partir dela, e em qual linha cada um aparece primeiro. */
function treeOf(lines: readonly RepertoireLine[]): Tree {
  const tree: Tree = new Map();
  lines.forEach((line, index) => {
    const chess = new Chess();
    for (const san of line.moves.split(' ')) {
      const key = positionKey(chess.fen());
      const moves = tree.get(key) ?? new Map<string, number>();
      tree.set(key, moves);
      const played = chess.move(san).san;
      if (!moves.has(played)) moves.set(played, index);
    }
  });
  return tree;
}

/** Onde a pessoa saiu do repertório numa partida. */
export interface Departure {
  /** meios-lances já feitos quando ela saiu; é também o número do lance dela na partida, contando de 0 */
  ply: number;
  fen: string;
  played: string;
  /** o que o repertório joga nessa posição */
  expected: string[];
  /** índice da linha que ensina isso */
  line: number;
}

/** Lances da pessoa dentro das linhas para dizer que ela jogou esta abertura, e não outra que começa igual. */
const ENTERED = 2;

/** Null se a partida não é desta abertura; `left` é null se a pessoa seguiu as linhas até elas acabarem ou o adversário sair delas. */
export function followed(tree: Tree, side: Side, sans: readonly string[]): { left: Departure | null } | null {
  const chess = new Chess();
  let own = 0;
  for (let ply = 0; ply < sans.length; ply++) {
    const fen = chess.fen();
    const moves = tree.get(positionKey(fen));
    if (!moves) break;
    const mine = chess.turn() === side;
    let san: string;
    try {
      san = chess.move(sans[ply]).san;
    } catch {
      break;
    }
    if (moves.has(san)) {
      if (mine) own += 1;
      continue;
    }
    if (!mine || own < ENTERED) break;
    const [[, line]] = moves;
    return { left: { ply, fen, played: san, expected: [...moves.keys()], line } };
  }
  return own >= ENTERED ? { left: null } : null;
}

export interface Habit extends Departure {
  /** quantas vezes ela fez o mesmo lance nessa posição */
  times: number;
  /** a partida mais recente em que isso aconteceu */
  gameId: string;
}

/** O repertório contra as partidas da pessoa: quantas entraram nele e em que lances ela costuma sair. */
export function compareGames(repertoire: Pick<Repertoire, 'side' | 'lines'>, games: readonly SavedGame[]): { games: number; kept: number; habits: Habit[] } {
  const tree = treeOf(repertoire.lines);
  const habits = new Map<string, Habit>();
  let entered = 0;
  let kept = 0;
  for (const game of [...games].sort((a, b) => b.createdAt - a.createdAt)) {
    if (game.userColor !== repertoire.side || /^\[FEN "/m.test(game.pgn)) continue;
    const result = followed(tree, repertoire.side, sanList(game.pgn));
    if (!result) continue;
    entered += 1;
    if (!result.left) {
      kept += 1;
      continue;
    }
    const key = `${positionKey(result.left.fen)} ${result.left.played}`;
    const habit = habits.get(key);
    if (habit) habit.times += 1;
    else habits.set(key, { ...result.left, times: 1, gameId: game.id });
  }
  return { games: entered, kept, habits: [...habits.values()].sort((a, b) => b.times - a.times) };
}
