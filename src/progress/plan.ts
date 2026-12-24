import type { I18n, Text } from '../i18n';
import { suggestBot } from '../bots/ladder';
import { LESSONS, lessonsOf, levelForRating } from '../learn/catalog';
import { dueReviews, type LearnState } from '../learn/progress';
import type { Lesson } from '../learn/types';
import type { Profile } from '../storage/profile';
import { dueFailed, themeStats, type PuzzleRecord } from '../train/history';
import { findTheme } from '../train/themes';
import type { Activity, DayLog } from './day';
import type { Insights, Mistake } from './insights';
import { hasTimeProblem, mainRhythm } from './timing';

/** Nível em que o jogador está estudando: o do nivelamento (ou do rating dele), nunca antes da primeira lição em aberto. */
export function currentLevel(profile: Profile, learn: LearnState): number {
  const placed = profile.placedLevel ?? (profile.siteRatings?.blitz ? levelForRating(profile.siteRatings.blitz) : 0);
  const open = [0, 1, 2, 3, 4].find((level) => level >= placed && lessonsOf(level).some((lesson) => !learn.lessons.get(lesson.id)?.done));
  return open ?? placed;
}

/** Lições que ensinam a mover as peças, até o xeque-mate. */
const MOVES_LESSONS = lessonsOf(0).filter((lesson) => lesson.order <= 9);

/** Ainda está aprendendo a mover as peças: problema e partida só atrapalham. */
export const learningMoves = (profile: Profile, learn: LearnState): boolean =>
  profile.placedLevel === 0 && profile.puzzle.n === 0 && MOVES_LESSONS.some((lesson) => !learn.lessons.get(lesson.id)?.done);

/** A próxima lição a fazer. */
export function upNext(profile: Profile, learn: LearnState): Lesson | undefined {
  const level = currentLevel(profile, learn);
  const open = (lesson: Lesson) => !learn.lessons.get(lesson.id)?.done;
  return LESSONS.find((lesson) => lesson.level >= level && open(lesson)) ?? LESSONS.find(open);
}

export interface MistakeRecord {
  solved: number;
  tries: number;
  at: number;
}

export const pendingMistakes = (insights: Insights | null, records: ReadonlyMap<string, MistakeRecord>): Mistake[] =>
  (insights?.mistakes ?? []).filter((mistake) => (records.get(mistake.id)?.solved ?? 0) === 0);

export interface Task {
  kind: Activity;
  title: string;
  detail: string;
  to: string;
  done: number;
  target: number;
}

interface PlanInput {
  i18n: I18n;
  profile: Profile;
  learn: LearnState;
  today: DayLog;
  puzzles: ReadonlyMap<string, PuzzleRecord>;
  mistakes: readonly Mistake[];
}

/** A sessão de hoje: o que fazer, em que ordem e quanto, conforme o tempo que o jogador reservou. */
export function buildTasks({ i18n, profile, learn, today, puzzles, mistakes }: PlanInput): Task[] {
  const { t, tx, count } = i18n;
  const minutes = profile.minutesPerDay;
  const tasks: Task[] = [];

  const due = dueReviews(learn);
  if (due.length > 0 || today.reviews > 0) {
    const target = Math.min(due.length + today.reviews, 3);
    tasks.push({
      kind: 'reviews',
      title: t('plan.reviews'),
      detail: due.length > 0 ? count('learn.reviewsDue', due.length) : t('plan.done'),
      to: due.length > 0 ? `/aprender/${due[0]}?modo=prova` : '/aprender',
      done: Math.min(today.reviews, target),
      target,
    });
  }

  const next = upNext(profile, learn);
  const novice = learningMoves(profile, learn);
  if (next || today.lessons > 0) {
    const target = novice ? Math.max(1, Math.round(minutes / 15)) : 1;
    tasks.push({
      kind: 'lessons',
      title: t('plan.lesson'),
      detail: next ? `${tx(next.title)}, ${t('learn.minutes', { n: next.minutes })}` : t('plan.done'),
      to: next ? `/aprender/${next.id}` : '/aprender',
      done: Math.min(today.lessons, target),
      target,
    });
  }
  if (novice) return tasks;

  const puzzleTarget = Math.max(5, Math.round(minutes / 3));
  tasks.push({
    kind: 'puzzles',
    title: t('plan.puzzles'),
    detail: t('train.yourRating', { n: profile.puzzle.r }),
    to: '/treinar/problemas',
    done: Math.min(today.puzzles, puzzleTarget),
    target: puzzleTarget,
  });

  const failed = dueFailed(puzzles).length;
  if (failed > 0 || today.redone > 0) {
    const target = Math.min(failed + today.redone, 5);
    tasks.push({
      kind: 'redone',
      title: t('plan.redo'),
      detail: failed > 0 ? count('train.reviewDue', failed) : t('plan.done'),
      to: '/treinar/problemas?modo=revisao',
      done: Math.min(today.redone, target),
      target,
    });
  }

  if (mistakes.length > 0 || today.mistakes > 0) {
    const target = Math.min(mistakes.length + today.mistakes, minutes >= 30 ? 5 : 3);
    tasks.push({
      kind: 'mistakes',
      title: t('plan.mistakes'),
      detail: mistakes.length > 0 ? count('plan.mistakesLeft', mistakes.length) : t('plan.done'),
      to: '/treinar/erros',
      done: Math.min(today.mistakes, target),
      target,
    });
  }

  if (minutes >= 30) {
    const target = minutes >= 60 ? 2 : 1;
    const mine = profile.bots.blitz.n > 0 ? profile.bots.blitz.r : (profile.siteRatings?.blitz ?? profile.bots.rapid.r);
    tasks.push({
      kind: 'games',
      title: t('plan.game'),
      detail: t('plan.gameDetail', { name: suggestBot(mine).name }),
      to: '/jogar',
      done: Math.min(today.games, target),
      target,
    });
  }
  return tasks;
}

export interface Advice {
  title: string;
  detail: string;
  to: string;
  action: string;
}

interface AdviceInput {
  i18n: I18n;
  insights: Insights | null;
  puzzles: ReadonlyMap<string, PuzzleRecord>;
  mistakes: readonly Mistake[];
  learn: LearnState;
  profile: Profile;
}

/** a lição sobre gestão do tempo */
const TIME_LESSON = 'n2-29-gestao-do-tempo';

const PHASE_SKILL = { open: 'openings', mid: 'tactics', end: 'endgames' } as const;

/** "O que estudar agora": até quatro recomendações tiradas dos números do próprio jogador. */
export function buildAdvice({ i18n, insights, puzzles, mistakes, learn, profile }: AdviceInput): Advice[] {
  const { t, tx } = i18n;
  const advice: Advice[] = [];
  const percent = (value: number) => Math.round(value);

  if (!insights || insights.games === 0) {
    advice.push({ title: t('advice.import.title'), detail: t('advice.import.detail'), to: '/partidas', action: t('advice.import.action') });
  } else if (insights.analyzed < Math.min(insights.games, 5)) {
    advice.push({ title: t('advice.analyze.title'), detail: t('advice.analyze.detail', { n: insights.games - insights.analyzed }), to: '/partidas', action: t('advice.analyze.action') });
  }

  if (insights && insights.analyzed >= 3) {
    if (insights.perGame.blunder >= 1.5) {
      advice.push({
        title: t('advice.blunders.title'),
        detail: t('advice.blunders.detail', { n: insights.perGame.blunder.toFixed(1) }),
        to: '/treinar/problemas?tema=hangingPiece',
        action: t('advice.blunders.action'),
      });
    }
    const phases = (['open', 'mid', 'end'] as const).filter((phase) => insights.phases[phase].moves >= 30 && insights.phases[phase].accuracy !== null);
    if (phases.length >= 2) {
      const ranked = [...phases].sort((a, b) => insights.phases[a].accuracy! - insights.phases[b].accuracy!);
      const worst = ranked[0];
      const best = ranked[ranked.length - 1];
      if (insights.phases[best].accuracy! - insights.phases[worst].accuracy! >= 4) {
        const skill = PHASE_SKILL[worst];
        const level = currentLevel(profile, learn);
        const lesson = LESSONS.find((item) => item.skill === skill && item.level <= level + 1 && !learn.lessons.get(item.id)?.done);
        advice.push({
          title: t(`advice.phase.${worst}`),
          detail: t('advice.phase.detail', { worst: percent(insights.phases[worst].accuracy!), best: percent(insights.phases[best].accuracy!) }),
          to: lesson ? `/aprender/${lesson.id}` : worst === 'end' ? '/treinar/problemas?tema=endgame' : worst === 'open' ? '/treinar/problemas?tema=opening' : '/treinar/problemas?tema=middlegame',
          action: lesson ? tx(lesson.title) : t('advice.phase.action'),
        });
      }
    }
    const rhythm = mainRhythm(insights.timing);
    const timing = rhythm && insights.timing[rhythm];
    if (timing && hasTimeProblem(timing)) {
      advice.push({
        title: t('advice.time.title'),
        detail: t('advice.time.detail', { lost: timing.timeLosses, total: timing.losses }),
        to: `/aprender/${TIME_LESSON}`,
        action: t('advice.time.action'),
      });
    }
    const badOpening = insights.openings.find((opening) => opening.games >= 4 && opening.score < 0.35);
    if (badOpening) {
      advice.push({
        title: t('advice.opening.title', { name: tx(badOpening.name) }),
        detail: t('advice.opening.detail', { n: badOpening.games, score: percent(badOpening.score * 100) }),
        to: '/treinar/aberturas',
        action: t('advice.opening.action'),
      });
    }
  }

  const weakTheme = themeStats(puzzles)
    .filter((stat) => stat.seen >= 6 && findTheme(stat.theme) && !['opening', 'middlegame', 'endgame'].includes(stat.theme))
    .sort((a, b) => a.solved / a.seen - b.solved / b.seen)[0];
  if (weakTheme && weakTheme.solved / weakTheme.seen < 0.55) {
    const theme: { name: Text } = findTheme(weakTheme.theme)!;
    advice.push({
      title: t('advice.theme.title', { name: tx(theme.name) }),
      detail: t('advice.theme.detail', { solved: weakTheme.solved, seen: weakTheme.seen }),
      to: `/treinar/problemas?tema=${weakTheme.theme}`,
      action: t('advice.theme.action'),
    });
  }

  if (mistakes.length >= 3) {
    advice.push({ title: t('advice.mistakes.title'), detail: t('advice.mistakes.detail', { n: mistakes.length }), to: '/treinar/erros', action: t('advice.mistakes.action') });
  }
  return advice.slice(0, 4);
}
