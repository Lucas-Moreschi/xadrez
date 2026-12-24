import type { Lesson, TestStep } from './types';

// Todas as lições entram aqui direto dos arquivos de content/lessons. Este módulo é grande,
// por isso só é carregado quando o usuário abre a área de aprender.
const files = import.meta.glob<Lesson>('/content/lessons/n*/*.json', { eager: true, import: 'default' });

export const LESSONS: Lesson[] = Object.values(files).sort((a, b) => a.level - b.level || a.order - b.order);

const byId = new Map(LESSONS.map((lesson) => [lesson.id, lesson]));
export const findLesson = (id: string): Lesson | undefined => byId.get(id);

export const LEVELS = [0, 1, 2, 3, 4] as const;
export type Level = (typeof LEVELS)[number];
/** faixa de rating (blitz) que cada nível cobre */
export const LEVEL_RATING: Record<Level, [number, number]> = { 0: [0, 600], 1: [600, 1000], 2: [1000, 1400], 3: [1400, 1800], 4: [1800, 2200] };

export const lessonsOf = (level: number): Lesson[] => LESSONS.filter((lesson) => lesson.level === level);

export function nextLesson(after: Lesson): Lesson | undefined {
  return LESSONS[LESSONS.indexOf(after) + 1];
}

/** Nível do currículo que corresponde a um rating. */
export function levelForRating(rating: number): Level {
  for (const level of LEVELS) if (rating < LEVEL_RATING[level][1]) return level;
  return 4;
}

/** Perguntas para o teste de nivelamento: uma de cada lição do nível, espalhadas, até `count`. */
export function placementQuestions(level: number, count: number): TestStep[] {
  const lessons = lessonsOf(level).filter((lesson) => lesson.test.length > 0);
  if (lessons.length === 0) return [];
  const picked: TestStep[] = [];
  const stride = lessons.length / Math.min(count, lessons.length);
  for (let i = 0; picked.length < count && i < count * 3; i++) {
    const lesson = lessons[Math.floor((i * stride) % lessons.length)];
    const round = Math.floor(i / lessons.length);
    // Perguntas de escolha simples dizem pouco sobre saber jogar: prefere as de lance.
    const ranked = [...lesson.test].sort((a, b) => Number(a.type === 'choice') - Number(b.type === 'choice'));
    const question = ranked[round % ranked.length];
    if (question && !picked.includes(question)) picked.push(question);
  }
  return picked;
}
