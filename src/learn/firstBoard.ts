import type { Side } from '../chess/clock';
import { parked } from './parked';
import type { Lesson, Step } from './types';

/** Meio de uma partida qualquer, para as telas que não têm posição própria. */
export const SHOWCASE = 'r1bqk2r/ppp2ppp/2np1n2/2b1p3/2B1P3/2NP1N2/PPP2PPP/R1BQK2R w';

export interface Scene {
  fen: string;
  orientation: Side;
}

function sceneOf(steps: readonly Step[], saved: string): Scene {
  const step = steps[parked(saved, steps.length)?.index ?? 0];
  if (!step || !('fen' in step) || !step.fen) return { fen: SHOWCASE, orientation: 'w' };
  return { fen: step.fen, orientation: step.orientation ?? (step.fen.split(' ')[1] === 'b' ? 'b' : 'w') };
}

/** A posição em que a aula (ou a prova) vai abrir, contando com o ponto onde a pessoa parou. */
export const lessonScene = (lesson: Lesson, part: 'steps' | 'test'): Scene =>
  part === 'steps' ? sceneOf(lesson.steps, `aula:${lesson.id}`) : sceneOf(lesson.test, `prova:${lesson.id}`);
