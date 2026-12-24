import type { Side } from '../chess/clock';
import { drawTest } from './draw';
import { parked } from './parked';
import type { LessonProgress } from './progress';
import type { Lesson, Step, TestStep } from './types';

/** Meio de uma partida qualquer, para as telas que não têm posição própria. */
export const SHOWCASE = 'r1bqk2r/ppp2ppp/2np1n2/2b1p3/2B1P3/2NP1N2/PPP2PPP/R1BQK2R w';

export interface Scene {
  fen: string;
  orientation: Side;
}

export interface Test {
  steps: TestStep[];
  seed: number;
}

/**
 * A prova de agora. A semente vem de quantas vezes a pessoa já a fez: cada tentativa sai diferente,
 * e as telas que mostram a primeira posição concordam entre si.
 */
export function testOf(lesson: Lesson, progress: LessonProgress | undefined): Test {
  const saved = parked(`prova:${lesson.id}`, lesson.test.length);
  const seed = saved ? (saved.seed ?? 0) : (progress?.attempts ?? 0) + 1;
  return { seed, steps: drawTest(lesson, seed, Boolean(progress?.done)) };
}

/** O lado que aparece embaixo num passo; undefined quando ele não tem posição própria. */
export function facing(step: Step): Side | undefined {
  if (step.type === 'collect') return 'w';
  if (!('fen' in step) || !step.fen) return undefined;
  return step.orientation ?? (step.fen.split(' ')[1] === 'b' ? 'b' : 'w');
}

/** A posição em que a aula ou a prova vai abrir, contando com o ponto onde a pessoa parou. */
export function sceneOf(steps: readonly Step[], saved: string): Scene {
  const step = steps[parked(saved, steps.length)?.index ?? 0];
  if (!step || !('fen' in step) || !step.fen) return { fen: SHOWCASE, orientation: 'w' };
  return { fen: step.fen, orientation: facing(step) ?? 'w' };
}
