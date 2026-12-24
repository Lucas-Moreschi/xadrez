import { useEffect, useMemo, useState } from 'react';
import { LESSONS } from '../learn/catalog';
import type { LearnState } from '../learn/progress';
import { getData, onDataChange, putData } from '../storage/data';
import type { Profile } from '../storage/profile';
import { EMPTY_DAY, totalOf, type Activity, type DayLog } from './day';
import type { Insights } from './insights';
import { currentLevel, learningMoves } from './plan';
import { dayKey } from './streak';
import { hasTimeProblem, mainRhythm } from './timing';

// Plano da semana: quanto de cada coisa fazer de segunda a domingo. A sessão do dia diz o que fazer agora;
// este plano garante que, no fim da semana, o tempo tenha ido para onde rende mais naquele nível.

export type GoalKind = Extract<Activity, 'lessons' | 'games' | 'puzzles' | 'mistakes' | 'endgames' | 'openings'>;

/** Por que a meta está maior do que o padrão do nível. */
export type GoalReason = 'blunders' | 'phaseOpen' | 'phaseMid' | 'phaseEnd' | 'time';

export interface WeekGoal {
  kind: GoalKind;
  target: number;
  reason?: GoalReason;
}

/** O plano é montado uma vez por semana e guardado: a meta não muda de lugar enquanto a pessoa corre atrás dela. */
export interface WeekPlan {
  /** segunda-feira, "2026-12-21" */
  start: string;
  level: number;
  minutes: number;
  goals: WeekGoal[];
  /** só lições: a pessoa ainda aprende a mover as peças */
  novice?: boolean;
}

/** dias de estudo por semana que o plano supõe: sobram dois de folga */
export const STUDY_DAYS = 5;

/** Divisão sugerida do tempo de estudo por nível. A estratégia vai junto com as lições. */
const SHARES = [
  { tactics: 0.5, games: 0.3, endgames: 0.1, strategy: 0.05, openings: 0.05 },
  { tactics: 0.5, games: 0.3, endgames: 0.1, strategy: 0.05, openings: 0.05 },
  { tactics: 0.4, games: 0.25, endgames: 0.15, strategy: 0.1, openings: 0.1 },
  { tactics: 0.3, games: 0.25, endgames: 0.15, strategy: 0.2, openings: 0.1 },
  { tactics: 0.25, games: 0.25, endgames: 0.15, strategy: 0.2, openings: 0.15 },
];
/** O motivo dito nas boas-vindas puxa o tempo: quem quer subir de rating faz mais tática; os outros jogam mais. */
function tilt(share: (typeof SHARES)[number], motive: Profile['motive']): (typeof SHARES)[number] {
  if (!motive) return share;
  const move = motive === 'rating' ? 0.05 : -0.1;
  return { ...share, tactics: share.tactics + move, games: share.games - move };
}
/** parte do tempo reservada para as lições do curso, enquanto houver lição em aberto */
const LESSON_SHARE = 0.25;
/** minutos que cada coisa costuma levar */
const COST = { puzzles: 1, games: 20, endgames: 5, openings: 3 };

/** A segunda-feira da semana de um instante, no fuso da pessoa. */
export function weekStart(now = Date.now()): Date {
  const date = new Date(now);
  date.setHours(12, 0, 0, 0); // meio-dia: mudança de horário de verão não troca o dia
  date.setDate(date.getDate() - ((date.getDay() + 6) % 7));
  return date;
}

export function weekDays(start: string): string[] {
  const [year, month, day] = start.split('-').map(Number);
  return Array.from({ length: 7 }, (_, i) => dayKey(new Date(year, month - 1, day + i, 12).getTime()));
}

interface WeekInput {
  profile: Profile;
  learn: LearnState;
  insights: Insights | null;
  /** erros próprios ainda não resolvidos */
  mistakes: number;
  now?: number;
}

/** A fase em que a pessoa joga claramente pior, se houver partidas suficientes para dizer. */
export function weakPhase(insights: Insights | null): 'open' | 'mid' | 'end' | null {
  if (!insights || insights.analyzed < 3) return null;
  const phases = (['open', 'mid', 'end'] as const).filter((phase) => insights.phases[phase].moves >= 30 && insights.phases[phase].accuracy !== null);
  if (phases.length < 2) return null;
  const ranked = [...phases].sort((a, b) => insights.phases[a].accuracy! - insights.phases[b].accuracy!);
  const gap = insights.phases[ranked[ranked.length - 1]].accuracy! - insights.phases[ranked[0]].accuracy!;
  return gap >= 4 ? ranked[0] : null;
}

export function buildWeek({ profile, learn, insights, mistakes, now = Date.now() }: WeekInput): WeekPlan {
  const level = currentLevel(profile, learn);
  const minutes = profile.minutesPerDay;
  const total = minutes * STUDY_DAYS;
  const share = tilt(SHARES[level] ?? SHARES[0], profile.motive);
  const open = LESSONS.filter((lesson) => lesson.level >= level && !learn.lessons.get(lesson.id)?.done);
  const rest = total * (open.length > 0 ? 1 - LESSON_SHARE : 1);

  const weak = weakPhase(insights);
  const blunders = insights !== null && insights.analyzed >= 3 && insights.perGame.blunder >= 1.5;
  const rhythm = insights ? mainRhythm(insights.timing) : undefined;
  const timing = rhythm && insights?.timing[rhythm];
  const late = timing ? hasTimeProblem(timing) : false;

  const goals: WeekGoal[] = [];
  const add = (kind: GoalKind, target: number, reason?: GoalReason) => goals.push(reason ? { kind, target, reason } : { kind, target });

  if (open.length > 0) {
    const next = open.slice(0, 8);
    const each = next.reduce((sum, lesson) => sum + lesson.minutes, 0) / next.length;
    add('lessons', Math.min(open.length, Math.max(1, Math.round((total * LESSON_SHARE + rest * share.strategy) / each))));
  }
  if (learningMoves(profile, learn)) return { start: dayKey(weekStart(now).getTime()), level, minutes, goals, novice: true };
  add('games', Math.max(1, Math.round((rest * share.games) / COST.games)), late ? 'time' : undefined);
  const tactics = (rest * share.tactics * (weak === 'mid' || blunders ? 1.2 : 1)) / COST.puzzles;
  add('puzzles', Math.max(10, Math.round(tactics / 5) * 5), blunders ? 'blunders' : weak === 'mid' ? 'phaseMid' : undefined);
  if (mistakes > 0) add('mistakes', Math.min(mistakes, Math.max(3, Math.round(minutes / 5))));
  // No primeiro nível, finais e aberturas vêm dentro das próprias lições.
  if (level === 0) return { start: dayKey(weekStart(now).getTime()), level, minutes, goals };
  add('endgames', Math.max(1, Math.round((rest * share.endgames * (weak === 'end' ? 2 : 1)) / COST.endgames)), weak === 'end' ? 'phaseEnd' : undefined);
  add('openings', Math.max(1, Math.round((rest * share.openings * (weak === 'open' ? 2 : 1)) / COST.openings)), weak === 'open' ? 'phaseOpen' : undefined);

  return { start: dayKey(weekStart(now).getTime()), level, minutes, goals };
}

export interface WeekProgress {
  goals: Array<WeekGoal & { done: number }>;
  /** dias da semana com alguma atividade */
  studied: number;
  /** quanto do plano está feito, de 0 a 1, cada meta com o mesmo peso */
  ratio: number;
}

export function weekProgress(plan: WeekPlan, days: ReadonlyMap<string, DayLog>): WeekProgress {
  const logs = weekDays(plan.start).map((key) => days.get(key) ?? EMPTY_DAY);
  const goals = plan.goals.map((goal) => ({ ...goal, done: logs.reduce((sum, log) => sum + (log[goal.kind] ?? 0), 0) }));
  return {
    goals,
    studied: logs.filter((log) => totalOf(log) > 0).length,
    ratio: goals.length ? goals.reduce((sum, goal) => sum + Math.min(1, goal.done / goal.target), 0) / goals.length : 0,
  };
}

/** O plano desta semana. Cria na primeira visita da semana e refaz se a pessoa mudar o tempo por dia. */
export function useWeekPlan(input: Omit<WeekInput, 'now'>, ready: boolean): { plan: WeekPlan | null; rebuild: () => void } {
  const start = dayKey(weekStart().getTime());
  const [saved, setSaved] = useState<WeekPlan | null | undefined>(undefined);

  useEffect(() => {
    let alive = true;
    const load = () => void getData<WeekPlan>('train', `week:${start}`).then((plan) => alive && setSaved(plan ?? null));
    load();
    const stop = onDataChange((ns, key) => ns === 'train' && key === `week:${start}` && load());
    return () => {
      alive = false;
      stop();
    };
  }, [start]);

  const { profile } = input;
  const usable = saved && saved.minutes === profile.minutesPerDay && Boolean(saved.novice) === learningMoves(profile, input.learn) ? saved : null;
  const rebuild = () => void putData('train', `week:${start}`, buildWeek(input));

  useEffect(() => {
    // Espera o relatório carregar: sem ele o plano nasceria sem as fraquezas.
    if (ready && input.insights && saved !== undefined && !usable) rebuild();
  }, [ready, input.insights, saved, usable]); // eslint-disable-line react-hooks/exhaustive-deps

  return useMemo(() => ({ plan: usable, rebuild }), [usable, input.insights, input.mistakes, profile, input.learn]); // eslint-disable-line react-hooks/exhaustive-deps
}
