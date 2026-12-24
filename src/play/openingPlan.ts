import { Chess } from 'chess.js';
import type { Side } from '../chess/clock';
import { allOpenings } from '../chess/openings';
import type { Text } from '../i18n';
import { getData } from '../storage/data';
import { REPERTOIRES } from '../train/repertoires';

/** Uma abertura para o bot seguir. Vai inteira dentro da partida salva: mudar o repertório depois não a quebra. */
export interface OpeningPlan {
  id: string;
  name: Text;
  /** de quem é a abertura: o lado que escolhe entrar nela */
  side: Side;
  /** linhas em SAN, da posição inicial */
  lines: string[];
}

export interface OpeningGroup {
  id: 'mine' | 'repertoires' | 'named';
  plans: OpeningPlan[];
}

interface CustomLine {
  name: string;
  side: Side;
  moves: string;
}

/** Tudo o que dá para escolher: o repertório da pessoa, os prontos e as aberturas com nome. */
export async function loadOpeningPlans(): Promise<OpeningGroup[]> {
  const custom = (await getData<{ lines: CustomLine[] }>('train', 'myrep'))?.lines ?? [];
  const mine = custom.map((line, i) => ({ id: `minha-${i}`, name: { pt: line.name, en: line.name }, side: line.side, lines: [line.moves] }));
  const whole = (['w', 'b'] as const)
    .map((side) => ({
      id: `meu-${side}`,
      name: { pt: `Meu repertório de ${side === 'w' ? 'brancas' : 'pretas'}`, en: `My ${side === 'w' ? 'White' : 'Black'} repertoire` },
      side,
      lines: custom.filter((line) => line.side === side).map((line) => line.moves),
    }))
    .filter((plan) => plan.lines.length > 0);
  return [
    { id: 'mine' as const, plans: [...whole, ...mine] },
    { id: 'repertoires' as const, plans: REPERTOIRES.map((item) => ({ id: item.id, name: item.name, side: item.side, lines: item.lines.map((line) => line.moves) })) },
    {
      id: 'named' as const,
      // Quem fez o último lance da sequência é quem escolheu a abertura: 1.e4 c5 é das pretas, 1.e4 e5 2.f4 é das brancas.
      plans: allOpenings().map(({ name, moves }) => ({ id: `nome-${moves.join('_')}`, name, side: moves.length % 2 === 1 ? ('w' as const) : ('b' as const), lines: [moves.join(' ')] })),
    },
  ].filter((group) => group.plans.length > 0);
}

const positionKey = (fen: string) => fen.split(' ').slice(0, 4).join(' ');
const START_KEY = positionKey(new Chess().fen());

type Tree = Map<string, Set<string>>;
const trees = new WeakMap<readonly string[], Tree>();

/** Posição -> lances das linhas a partir dela. Pela posição, e não pela ordem, para as transposições também valerem. */
function treeOf(lines: readonly string[]): Tree {
  let tree = trees.get(lines);
  if (tree) return tree;
  tree = new Map();
  for (const line of lines) {
    const chess = new Chess();
    for (const san of line.split(' ')) {
      const key = positionKey(chess.fen());
      const moves = tree.get(key) ?? new Set();
      tree.set(key, moves);
      moves.add(chess.move(san).san);
    }
  }
  trees.set(lines, tree);
  return tree;
}

/** Os lances que as linhas dão nesta posição; vazio quando a partida já saiu delas (ou elas acabaram). */
export const plannedMoves = (plan: OpeningPlan, fen: string): string[] => [...(treeOf(plan.lines).get(positionKey(fen)) ?? [])];

export function pickPlanned(plan: OpeningPlan, fen: string, random: () => number = Math.random): string | null {
  const moves = plannedMoves(plan, fen);
  return moves[Math.floor(random() * moves.length)] ?? null;
}

/** Os primeiros lances comuns a todas as linhas: é por eles que se entra na abertura. */
export function entryMoves(plan: OpeningPlan): string[] {
  const tree = treeOf(plan.lines);
  const chess = new Chess();
  const out: string[] = [];
  for (let key = START_KEY; ; key = positionKey(chess.fen())) {
    const moves = tree.get(key);
    if (moves?.size !== 1 || out.length >= 10) return out;
    const [san] = moves;
    chess.move(san);
    out.push(san);
  }
}
