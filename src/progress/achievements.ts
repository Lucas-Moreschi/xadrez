import { countOf, outcomeOf, upToDate } from '../analysis/digest';
import type { PieceName } from '../components/Piece';
import { LESSONS, lessonsOf } from '../learn/catalog';
import type { LearnState, LessonProgress } from '../learn/progress';
import { getData, listData } from '../storage/data';
import { listGames, type SavedGame } from '../storage/games';
import { loadProfile, updateProfile, type Profile } from '../storage/profile';
import { loadHistory, solvedCount } from '../train/history';

export interface AchievementInput {
  profile: Profile;
  learn: LearnState;
  games: readonly SavedGame[];
  /** problemas resolvidos sem erro, contando cada um uma vez */
  solved: number;
  rushBest: number;
  analyzed: number;
}

export type AchievementGroup = 'course' | 'tactics' | 'habit' | 'games';

export interface Achievement {
  id: string;
  group: AchievementGroup;
  piece: PieceName;
  /** parâmetro do texto (um rating, uma quantidade) */
  n?: number;
  /** quanto a pessoa já tem, e quanto precisa */
  progress: (input: AchievementInput) => [have: number, need: number];
}

const doneIn = (lessons: ReturnType<typeof lessonsOf>, learn: LearnState) => lessons.filter((lesson) => learn.lessons.get(lesson.id)?.done).length;

const level = (n: number, piece: PieceName): Achievement => ({
  id: `level${n}`,
  group: 'course',
  piece,
  progress: ({ learn }) => {
    const lessons = lessonsOf(n);
    return [doneIn(lessons, learn), Math.max(1, lessons.length)];
  },
});

const botWins = (games: readonly SavedGame[]) => games.filter((game) => game.source === 'bot' && game.botRating && outcomeOf(game) === 'win');
/** Só partida que valeu rating: com ajuda ou de uma posição montada, ganhar de um bot forte não diz nada. */
const bestBotWin = (games: readonly SavedGame[]) => Math.max(0, ...botWins(games).filter((game) => game.rated).map((game) => game.botRating!));
/** A primeira vitória aceita ajuda, desde que a partida comece do começo. */
const fromStart = (game: SavedGame) => !/^\[FEN "/m.test(game.pgn);

/** Só partidas em que se sabe quem é a pessoa: um lance brilhante do adversário não conta. */
const brilliants = (games: readonly SavedGame[]) => games.reduce((sum, game) => sum + (game.userColor && upToDate(game) ? countOf(game, 'brilliant') : 0), 0);

const solved = (n: number, piece: PieceName): Achievement => ({ id: `puzzles${n}`, group: 'tactics', piece, n, progress: ({ solved: have }) => [have, n] });
const tactic = (n: number, piece: PieceName): Achievement => ({ id: `tactic${n}`, group: 'tactics', piece, n, progress: ({ profile }) => [profile.puzzle.n >= 10 ? profile.puzzle.r : 0, n] });
const streak = (n: number, piece: PieceName): Achievement => ({ id: `streak${n}`, group: 'habit', piece, n, progress: ({ profile }) => [profile.streak.best, n] });
const bot = (n: number, piece: PieceName): Achievement => ({ id: `bot${n}`, group: 'games', piece, n, progress: ({ games }) => [bestBotWin(games), n] });

/** As conquistas, na ordem em que costumam sair. O texto de cada uma fica em i18n ("achv.<id>"). */
export const ACHIEVEMENTS: Achievement[] = [
  { id: 'lesson1', group: 'course', piece: 'pawn', progress: ({ learn }) => [Math.min(1, doneIn(LESSONS, learn)), 1] },
  level(0, 'pawn'),
  level(1, 'knight'),
  level(2, 'bishop'),
  level(3, 'rook'),
  level(4, 'queen'),
  solved(10, 'pawn'),
  solved(100, 'knight'),
  solved(1000, 'queen'),
  tactic(1000, 'bishop'),
  tactic(1500, 'rook'),
  tactic(2000, 'king'),
  { id: 'rush15', group: 'tactics', piece: 'knight', n: 15, progress: ({ rushBest }) => [rushBest, 15] },
  streak(3, 'pawn'),
  streak(7, 'rook'),
  streak(30, 'king'),
  { id: 'brilliant1', group: 'games', piece: 'knight', n: 1, progress: ({ games }) => [Math.min(1, brilliants(games)), 1] },
  { id: 'brilliant10', group: 'games', piece: 'queen', n: 10, progress: ({ games }) => [brilliants(games), 10] },
  { id: 'botWin', group: 'games', piece: 'pawn', progress: ({ games }) => [botWins(games).some(fromStart) ? 1 : 0, 1] },
  bot(1000, 'bishop'),
  bot(1500, 'rook'),
  bot(2000, 'king'),
  { id: 'analyzed10', group: 'games', piece: 'bishop', n: 10, progress: ({ analyzed }) => [analyzed, 10] },
];

/** Conquistas recém-obtidas (ainda sem data no perfil), para gravar. */
export function newAchievements(input: AchievementInput): Record<string, number> {
  const fresh: Record<string, number> = {};
  for (const { id, progress } of ACHIEVEMENTS) {
    if (input.profile.achievements[id]) continue;
    const [have, need] = progress(input);
    if (have >= need) fresh[id] = Date.now();
  }
  return fresh;
}

/** Confere tudo de novo, grava as conquistas que acabaram de sair e devolve quais são. */
export async function collectAchievements(): Promise<string[]> {
  const [profile, lessons, puzzles, games, three, five] = await Promise.all([
    loadProfile(),
    listData<LessonProgress>('lesson'),
    loadHistory(),
    listGames(),
    getData<{ best: number }>('train', 'rush:3'),
    getData<{ best: number }>('train', 'rush:5'),
  ]);
  const fresh = newAchievements({
    profile,
    learn: { loaded: true, lessons: new Map(lessons), reviews: new Map() },
    games,
    solved: solvedCount(puzzles),
    rushBest: Math.max(three?.best ?? 0, five?.best ?? 0),
    analyzed: games.filter((game) => game.userColor && game.result !== '*' && game.accuracy).length,
  });
  const ids = Object.keys(fresh);
  if (ids.length > 0) await updateProfile((latest) => ({ achievements: { ...fresh, ...latest.achievements } }));
  return ids;
}
