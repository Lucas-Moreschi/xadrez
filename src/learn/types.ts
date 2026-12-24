import type { Text } from '../i18n';
import type { CollectPiece } from './collect';

// Uma lição é um arquivo de dados (content/lessons/...). O formato está descrito em content/FORMATO.md,
// e tools/check-content.mjs confere cada posição com o motor antes de o conteúdo entrar.

export type Skill = 'rules' | 'tactics' | 'mates' | 'openings' | 'endgames' | 'strategy' | 'calculation' | 'practical';

interface Shown {
  /** setas ("e2e4") desenhadas no tabuleiro */
  arrows?: string[];
  /** casas destacadas */
  squares?: string[];
  /** lado que aparece embaixo; por padrão, quem joga */
  orientation?: 'w' | 'b';
}

export interface ExplainStep extends Shown {
  type: 'explain';
  text: Text;
  fen?: string;
}

export interface MoveStep extends Shown {
  type: 'move';
  fen: string;
  text: Text;
  /** lances aceitos, em notação inglesa (SAN) */
  solutions: string[];
  hint?: Text;
  /** mostrado depois do acerto */
  explain?: Text;
  /** resposta para lances errados específicos: SAN -> por que não */
  wrong?: Record<string, Text>;
  verify?: 'best' | 'mate' | 'none';
}

export interface LineStep extends Shown {
  type: 'line';
  fen: string;
  text: Text;
  /** lances alternados a partir de quem joga; o aluno joga os de índice par. "Qh5|Qf3" aceita qualquer um dos dois. */
  moves: string[];
  hint?: Text;
  explain?: Text;
  verify?: 'best' | 'mate' | 'none';
}

export interface SquaresStep extends Shown {
  type: 'squares';
  fen: string;
  text: Text;
  /** casas que o aluno precisa marcar (todas, e só elas) */
  answer: string[];
  explain?: Text;
}

export interface ChoiceStep extends Shown {
  type: 'choice';
  text: Text;
  fen?: string;
  options: Text[];
  /** índice da opção certa */
  answer: number;
  explain?: Text;
}

export interface CollectStep {
  type: 'collect';
  text: Text;
  piece: CollectPiece;
  at: string;
  targets: string[];
  blocks?: string[];
  /** limite de lances; sem ele, vale qualquer caminho */
  maxMoves?: number;
}

export interface PlayStep {
  type: 'play';
  fen: string;
  text: Text;
  /**
   * Contra o motor na força máxima: dar mate, segurar o empate, promover um peão,
   * converter uma vantagem ("convert") ou jogar o plano sem ficar pior ("hold").
   */
  goal: 'mate' | 'draw' | 'promote' | 'convert' | 'hold';
  maxMoves?: number;
  explain?: Text;
  orientation?: 'w' | 'b';
  /** confere cada lance na tabela de finais (até 7 peças; sem conexão, só o motor julga) */
  tablebase?: boolean;
}

export interface PuzzlesStep {
  type: 'puzzles';
  text: Text;
  themes: string[];
  rating: [number, number];
  count: number;
}

export type Step = ExplainStep | MoveStep | LineStep | SquaresStep | ChoiceStep | CollectStep | PlayStep | PuzzlesStep;
/** No teste só entram passos com resposta certa ou errada. */
export type TestStep = MoveStep | LineStep | SquaresStep | ChoiceStep;

interface LessonHead {
  id: string;
  level: 0 | 1 | 2 | 3 | 4;
  order: number;
  title: Text;
  summary: Text;
  minutes: number;
  skill: Skill;
}

/** O que as listas precisam saber de uma lição, sem o texto dela. */
export interface LessonInfo extends LessonHead {
  stepCount: number;
  testCount: number;
}

export interface Lesson extends LessonHead {
  steps: Step[];
  test: TestStep[];
}
