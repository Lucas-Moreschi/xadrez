import index from 'virtual:lessons';
import type { Lesson, LessonInfo } from './types';

// Aqui entra só o índice do curso (título, resumo, minutos), montado pelo vite.config.ts.
// O texto de cada lição é um arquivo à parte, baixado quando ela é aberta.
const files = import.meta.glob<Lesson>('/content/lessons/n*/*.json', { import: 'default' });

export const LESSONS: LessonInfo[] = index;

const byId = new Map(LESSONS.map((lesson) => [lesson.id, lesson]));
export const findLesson = (id: string): LessonInfo | undefined => byId.get(id);

const loading = new Map<string, Promise<Lesson>>();

/** O conteúdo de uma lição. Dá undefined se ela não existe; falha se o arquivo não chegou, e pedir de novo tenta de novo. */
export async function loadLesson(id: string): Promise<Lesson | undefined> {
  // "n1-03-espeto" mora em content/lessons/n1/03-espeto.json
  const file = byId.has(id) ? files[`/content/lessons/${id.replace('-', '/')}.json`] : undefined;
  if (!file) return undefined;
  const found =
    loading.get(id) ??
    file().then((lesson) => {
      if (!lesson) throw new Error('offline');
      return lesson;
    });
  loading.set(id, found);
  found.catch(() => loading.delete(id));
  return found;
}

export const LEVELS = [0, 1, 2, 3, 4] as const;
export type Level = (typeof LEVELS)[number];
/** faixa de rating (blitz) que cada nível cobre */
export const LEVEL_RATING: Record<Level, [number, number]> = { 0: [0, 600], 1: [600, 1000], 2: [1000, 1400], 3: [1400, 1800], 4: [1800, 2200] };

export const lessonsOf = (level: number): LessonInfo[] => LESSONS.filter((lesson) => lesson.level === level);

export function nextLesson(after: Pick<LessonInfo, 'id'>): LessonInfo | undefined {
  return LESSONS[LESSONS.findIndex((lesson) => lesson.id === after.id) + 1];
}

/** Nível do currículo que corresponde a um rating. */
export function levelForRating(rating: number): Level {
  for (const level of LEVELS) if (rating < LEVEL_RATING[level][1]) return level;
  return 4;
}
