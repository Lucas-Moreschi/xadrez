import { useEffect, useMemo, useState } from 'react';
import { LESSONS } from '../learn/catalog';
import type { LearnState } from '../learn/progress';
import { getData, onDataChange, putData } from '../storage/data';
import type { Profile } from '../storage/profile';
import { EMPTY_DAY, totalOf, type Activity, type DayLog } from './day';
import { diagnose } from './diagnosis';
import type { Insights } from './insights';
import { currentLevel, learningMoves, lessonMinutes, noviceLessons, UNIT } from './plan';
import { dayKey } from './streak';

// Um plano só. A semana define quanto de cada coisa fazer, de segunda a domingo; a sessão do dia (plan.ts)
// tira dela a parte de hoje; e os conselhos explicam por que ela é assim (diagnosis.ts).

export type GoalKind = Extract<Activity, 'lessons' | 'games' | 'puzzles' | 'mistakes' | 'drills' | 'endgames' | 'openings'>;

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
  /** jeito de montar o plano; os guardados com número menor são refeitos */
  rules?: number;
}

const RULES = 2;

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
/** e para as revisões, que aparecem conforme o dia e não têm meta */
const REVIEW_SHARE = 0.1;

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

export function buildWeek({ profile, learn, insights, mistakes, now = Date.now() }: WeekInput): WeekPlan {
  const level = currentLevel(profile, learn);
  const minutes = profile.minutesPerDay;
  const total = minutes * STUDY_DAYS;
  const share = tilt(SHARES[level] ?? SHARES[0], profile.motive);
  const open = LESSONS.filter((lesson) => lesson.level >= level && !learn.lessons.get(lesson.id)?.done).length;
  const plan: WeekPlan = { start: dayKey(weekStart(now).getTime()), level, minutes, goals: [], rules: RULES };
  const add = (kind: GoalKind, target: number, reason?: GoalReason) => plan.goals.push(reason ? { kind, target, reason } : { kind, target });
  const units = (kind: GoalKind, time: number) => Math.max(1, Math.round(time / UNIT[kind]));

  if (learningMoves(profile, learn)) {
    add('lessons', Math.min(open, noviceLessons(minutes) * STUDY_DAYS));
    return { ...plan, novice: true };
  }

  const rest = total * (1 - REVIEW_SHARE - (open > 0 ? LESSON_SHARE : 0));
  const { phase, blunders, time } = diagnose(insights);
  const weak = phase?.worst;
  if (open > 0) add('lessons', Math.min(open, Math.max(1, Math.floor((total * LESSON_SHARE + rest * share.strategy) / lessonMinutes(level)))));
  // Pelo menos duas partidas por semana, mesmo com pouco tempo: é nelas que o resto aparece.
  add('games', Math.max(2, units('games', rest * share.games)), time ? 'time' : undefined);

  // O tempo de tática se divide entre os erros próprios, os treinos rápidos e os problemas.
  let tactics = rest * share.tactics * (weak === 'mid' || blunders ? 1.2 : 1);
  if (level <= 1) {
    const drills = Math.max(1, Math.round((tactics * 0.2) / UNIT.drills));
    add('drills', drills, blunders ? 'blunders' : undefined);
    tactics -= drills * UNIT.drills;
  }
  const own = Math.min(mistakes, Math.max(3, Math.round(minutes / 5)));
  if (own > 0) {
    add('mistakes', own);
    tactics -= own * UNIT.mistakes;
  }
  add('puzzles', Math.max(5, Math.floor(tactics / UNIT.puzzles / 5) * 5), blunders ? 'blunders' : weak === 'mid' ? 'phaseMid' : undefined);
  // No primeiro nível, finais e aberturas vêm dentro das próprias lições.
  if (level === 0) return plan;
  add('endgames', units('endgames', rest * share.endgames * (weak === 'end' ? 2 : 1)), weak === 'end' ? 'phaseEnd' : undefined);
  add('openings', units('openings', rest * share.openings * (weak === 'open' ? 2 : 1)), weak === 'open' ? 'phaseOpen' : undefined);
  return plan;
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

/**
 * O plano desta semana. Cria na primeira visita da semana e refaz se a pessoa mudar o tempo por dia.
 * Enquanto o relatório das partidas não chega, vale um plano provisório, que não é guardado.
 */
export function useWeekPlan(input: Omit<WeekInput, 'now'>, ready: boolean): { plan: WeekPlan; rebuild: () => void } {
  const start = dayKey(weekStart().getTime());
  const [saved, setSaved] = useState<WeekPlan | null | undefined>(undefined);

  useEffect(() => {
    let alive = true;
    const load = () =>
      void getData<WeekPlan>('train', `week:${start}`).then(
        (plan) => alive && setSaved(plan ?? null),
        () => undefined,
      );
    load();
    const stop = onDataChange((ns, key) => ns === 'train' && key === `week:${start}` && load());
    return () => {
      alive = false;
      stop();
    };
  }, [start]);

  const { profile, learn, insights, mistakes } = input;
  const usable = saved && saved.rules === RULES && saved.minutes === profile.minutesPerDay && Boolean(saved.novice) === learningMoves(profile, learn) ? saved : null;
  const rebuild = () => void putData('train', `week:${start}`, buildWeek(input));

  useEffect(() => {
    if (ready && insights && saved !== undefined && !usable) rebuild();
  }, [ready, insights, saved, usable]); // eslint-disable-line react-hooks/exhaustive-deps

  const plan = useMemo(() => usable ?? buildWeek({ profile, learn, insights, mistakes }), [usable, profile, learn, insights, mistakes]);
  return { plan, rebuild };
}
