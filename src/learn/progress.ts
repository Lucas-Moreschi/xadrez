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

/** Acertos que concluem a lição: 80%, mas numa prova de quatro perguntas um erro também passa. */
export const needed = (total: number): number => (total < 4 ? total : Math.min(total - 1, Math.ceil(total * 0.8)));
const DAY = 24 * 60 * 60 * 1000;
/** dias até a próxima revisão, por estágio */
export const INTERVALS = [1, 3, 7, 16, 35, 90];

export const scoreOf = (results: readonly boolean[]) => (results.length ? results.filter(Boolean).length / results.length : 0);

export async function markStudied(id: string): Promise<void> {
  const current = await getData<LessonProgress>('lesson', id);
  if (current?.studied) return;
  await putData('lesson', id, { done: false, best: 0, attempts: 0, ...current, studied: true });
}

/** Quando a lição volta. Refazer a prova antes da data não adia a revisão: ainda não provou que lembra. */
export function scheduleReview(review: Review | undefined, passed: boolean, now: number): Review | undefined {
  if (!review) return passed ? { stage: 0, due: now + INTERVALS[0] * DAY } : undefined;
  if (!passed) return { stage: Math.max(0, review.stage - 1), due: now + DAY };
  if (review.due > now) return review;
  const stage = Math.min(review.stage + 1, INTERVALS.length - 1);
  return { stage, due: now + INTERVALS[stage] * DAY };
}

export interface TestOutcome {
  passed: boolean;
  score: number;
  /** o que esta prova valeu no dia: lição nova concluída, revisão que estava na data, ou nada */
  counts: 'lessons' | 'reviews' | null;
  /** dias até a próxima revisão */
  days: number;
}

/** Registra o resultado de uma prova (primeira vez ou revisão) e agenda a próxima revisão. */
export async function recordTest(id: string, results: readonly boolean[], now = Date.now()): Promise<TestOutcome> {
  const score = scoreOf(results);
  const passed = results.length > 0 && results.filter(Boolean).length >= needed(results.length);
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
  const next = scheduleReview(review, passed, now);
  if (next && next !== review) await putData('review', id, next);
  const counts = current.done ? (review && review.due <= now ? 'reviews' : null) : passed ? 'lessons' : null;
  return { passed, score, counts, days: next ? Math.max(1, Math.ceil((next.due - now) / DAY)) : 1 };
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
