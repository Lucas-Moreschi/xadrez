import { LESSONS, lessonsOf } from '../learn/catalog';
import type { LearnState } from '../learn/progress';
import type { SavedGame } from '../storage/games';
import type { Profile } from '../storage/profile';

export interface AchievementInput {
  profile: Profile;
  learn: LearnState;
  games: readonly SavedGame[];
  rushBest: number;
  analyzed: number;
}

interface Achievement {
  id: string;
  /** parâmetro do texto (um rating, uma quantidade) */
  n?: number;
  test: (input: AchievementInput) => boolean;
}

const levelDone = (level: number) => (input: AchievementInput) => {
  const lessons = lessonsOf(level);
  return lessons.length > 0 && lessons.every((lesson) => input.learn.lessons.get(lesson.id)?.done);
};

const bestBotWin = (games: readonly SavedGame[]) =>
  Math.max(0, ...games.filter((game) => game.source === 'bot' && game.botRating && game.userColor && (game.result === '1-0') === (game.userColor === 'w') && game.result !== '1/2-1/2').map((game) => game.botRating!));

/** As conquistas, na ordem em que costumam sair. O texto de cada uma fica em i18n ("achv.<id>"). */
export const ACHIEVEMENTS: Achievement[] = [
  { id: 'lesson1', test: ({ learn }) => LESSONS.some((lesson) => learn.lessons.get(lesson.id)?.done) },
  { id: 'level0', test: levelDone(0) },
  { id: 'level1', test: levelDone(1) },
  { id: 'level2', test: levelDone(2) },
  { id: 'level3', test: levelDone(3) },
  { id: 'level4', test: levelDone(4) },
  { id: 'puzzles10', n: 10, test: ({ profile }) => profile.puzzle.n >= 10 },
  { id: 'puzzles100', n: 100, test: ({ profile }) => profile.puzzle.n >= 100 },
  { id: 'puzzles1000', n: 1000, test: ({ profile }) => profile.puzzle.n >= 1000 },
  { id: 'tactic1000', n: 1000, test: ({ profile }) => profile.puzzle.n >= 10 && profile.puzzle.r >= 1000 },
  { id: 'tactic1500', n: 1500, test: ({ profile }) => profile.puzzle.n >= 10 && profile.puzzle.r >= 1500 },
  { id: 'tactic2000', n: 2000, test: ({ profile }) => profile.puzzle.n >= 10 && profile.puzzle.r >= 2000 },
  { id: 'streak3', n: 3, test: ({ profile }) => profile.streak.best >= 3 },
  { id: 'streak7', n: 7, test: ({ profile }) => profile.streak.best >= 7 },
  { id: 'streak30', n: 30, test: ({ profile }) => profile.streak.best >= 30 },
  { id: 'botWin', test: ({ games }) => bestBotWin(games) > 0 },
  { id: 'bot1000', n: 1000, test: ({ games }) => bestBotWin(games) >= 1000 },
  { id: 'bot1500', n: 1500, test: ({ games }) => bestBotWin(games) >= 1500 },
  { id: 'bot2000', n: 2000, test: ({ games }) => bestBotWin(games) >= 2000 },
  { id: 'rush15', n: 15, test: ({ rushBest }) => rushBest >= 15 },
  { id: 'analyzed10', n: 10, test: ({ analyzed }) => analyzed >= 10 },
];

/** Conquistas recém-obtidas (ainda sem data no perfil), para gravar. */
export function newAchievements(input: AchievementInput): Record<string, number> {
  const fresh: Record<string, number> = {};
  for (const achievement of ACHIEVEMENTS) {
    if (!input.profile.achievements[achievement.id] && achievement.test(input)) fresh[achievement.id] = Date.now();
  }
  return fresh;
}
