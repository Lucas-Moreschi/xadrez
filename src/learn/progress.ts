import { useEffect, useState } from 'react';
import { getData, listData, onDataChange, putData } from '../storage/data';

/** O que o app guarda sobre cada lição. */
export interface LessonProgress {
  /** passou na prova pelo menos uma vez */
  done: boolean;
  /** melhor nota na prova, de 0 a 1 */
  best: number;
  attempts: number;
  /** quando passou pela primeira vez */
  at?: number;
  /** já viu a aula até o fim (mesmo sem passar na prova) */
  studied?: boolean;
}

/** Revisão espaçada: cada lição aprendida volta de tempos em tempos, com intervalos cada vez maiores. */
export interface Review {
  stage: number;
  /** a partir de quando a revisão está pendente */
  due: number;
}

export const PASS = 0.8;
const DAY = 24 * 60 * 60 * 1000;
/** dias até a próxima revisão, por estágio */
export const INTERVALS = [1, 3, 7, 16, 35, 90];

export const scoreOf = (results: readonly boolean[]) => (results.length ? results.filter(Boolean).length / results.length : 0);

export async function markStudied(id: string): Promise<void> {
  const current = await getData<LessonProgress>('lesson', id);
  if (current?.studied) return;
  await putData('lesson', id, { done: false, best: 0, attempts: 0, ...current, studied: true });
}

/** Registra o resultado de uma prova (primeira vez ou revisão) e agenda a próxima revisão. */
export async function recordTest(id: string, results: readonly boolean[], now = Date.now()): Promise<{ passed: boolean; score: number }> {
  const score = scoreOf(results);
  const passed = score >= PASS;
  const current = (await getData<LessonProgress>('lesson', id)) ?? { done: false, best: 0, attempts: 0 };
  await putData('lesson', id, {
    ...current,
    done: current.done || passed,
    best: Math.max(current.best, score),
    attempts: current.attempts + 1,
    at: current.at ?? (passed ? now : undefined),
    studied: true,
  } satisfies LessonProgress);

  const review = await getData<Review>('review', id);
  if (passed) {
    // Primeira aprovação começa a fila; revisão aprovada sobe um estágio.
    const stage = review ? Math.min(review.stage + 1, INTERVALS.length - 1) : 0;
    await putData('review', id, { stage, due: now + INTERVALS[stage] * DAY } satisfies Review);
  } else if (review) {
    await putData('review', id, { stage: Math.max(0, review.stage - 1), due: now + DAY } satisfies Review);
  }
  return { passed, score };
}

export interface LearnState {
  loaded: boolean;
  lessons: Map<string, LessonProgress>;
  reviews: Map<string, Review>;
}

/** Progresso de todas as lições, atualizado sozinho quando algo muda. */
export function useLearnState(): LearnState {
  const [state, setState] = useState<LearnState>({ loaded: false, lessons: new Map(), reviews: new Map() });
  useEffect(() => {
    let alive = true;
    const load = () =>
      Promise.all([listData<LessonProgress>('lesson'), listData<Review>('review')]).then(
        ([lessons, reviews]) => alive && setState({ loaded: true, lessons: new Map(lessons), reviews: new Map(reviews) }),
        () => alive && setState((current) => ({ ...current, loaded: true })),
      );
    void load();
    const stop = onDataChange((ns) => {
      if (ns === 'lesson' || ns === 'review') void load();
    });
    return () => {
      alive = false;
      stop();
    };
  }, []);
  return state;
}

/** Lições com revisão pendente, da mais atrasada para a mais recente. */
export function dueReviews(state: LearnState, now = Date.now()): string[] {
  return [...state.reviews.entries()]
    .filter(([, review]) => review.due <= now)
    .sort((a, b) => a[1].due - b[1].due)
    .map(([id]) => id);
}
