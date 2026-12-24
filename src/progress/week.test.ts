import { describe, expect, it } from 'vitest';
import { LESSONS } from '../learn/catalog';
import type { LearnState } from '../learn/progress';
import { DEFAULT_PROFILE } from '../storage/profile';
import { EMPTY_DAY, type DayLog } from './day';
import { buildInsights, type Insights } from './insights';
import { emptyTiming } from './timing';
import { diagnose } from './diagnosis';
import { lessonMinutes, UNIT } from './plan';
import { buildWeek, STUDY_DAYS, weekDays, weekProgress, weekStart, type GoalKind, type WeekPlan } from './week';

const learn = { loaded: true, lessons: new Map(), reviews: new Map() } as unknown as LearnState;
const profile = { ...DEFAULT_PROFILE, placedLevel: 1 };
const empty = buildInsights([], new Map());
const insights = (over: Partial<Insights>): Insights => ({ ...empty, games: 20, analyzed: 20, ...over });
const target = (plan: WeekPlan, kind: GoalKind) => plan.goals.find((goal) => goal.kind === kind)?.target ?? 0;
const phase = (accuracy: number) => ({ accuracy, moves: 100 });
const noon = (year: number, month: number, day: number) => new Date(year, month - 1, day, 12).getTime();

describe('semana', () => {
  it('começa na segunda, inclusive vista do domingo e na virada do ano', () => {
    expect(weekDays('2026-12-28')).toEqual(['2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02', '2027-01-03']);
    expect(weekStart(noon(2026, 12, 27)).getDate()).toBe(21);
    expect(weekStart(noon(2026, 12, 28)).getDate()).toBe(28);
    expect(weekStart(new Date(2026, 11, 28, 0, 5).getTime()).getDate()).toBe(28);
  });
});

describe('metas', () => {
  const base = buildWeek({ profile, learn, insights: null, mistakes: 0 });

  it('cabe no tempo combinado e cresce com ele', () => {
    const short = buildWeek({ profile: { ...profile, minutesPerDay: 15 }, learn, insights: null, mistakes: 0 });
    const long = buildWeek({ profile: { ...profile, minutesPerDay: 60 }, learn, insights: null, mistakes: 0 });
    for (const kind of ['lessons', 'games', 'puzzles', 'endgames', 'openings'] as const) {
      expect(target(short, kind)).toBeGreaterThan(0);
      expect(target(base, kind)).toBeGreaterThanOrEqual(target(short, kind));
      expect(target(long, kind)).toBeGreaterThan(target(short, kind));
    }
    for (const placedLevel of [0, 1, 2, 3, 4]) {
      for (const minutesPerDay of [15, 30, 60]) {
        const plan = buildWeek({ profile: { ...profile, placedLevel, minutesPerDay, knowsRules: true }, learn, insights: null, mistakes: 40 });
        const time = plan.goals.reduce((sum, goal) => sum + goal.target * (goal.kind === 'lessons' ? lessonMinutes(plan.level) : UNIT[goal.kind]), 0);
        expect(time, `nível ${placedLevel}, ${minutesPerDay} min`).toBeLessThanOrEqual(minutesPerDay * STUDY_DAYS * 1.1 + 5);
      }
    }
  });
  it('iniciante treina mais tática; avançado, mais finais e aberturas', () => {
    const expert = buildWeek({ profile: { ...profile, placedLevel: 4 }, learn, insights: null, mistakes: 0 });
    expect(target(base, 'puzzles')).toBeGreaterThan(target(expert, 'puzzles'));
    expect(target(expert, 'openings')).toBeGreaterThan(target(base, 'openings'));
  });
  it('a fase fraca ganha mais espaço, com o motivo', () => {
    const plan = buildWeek({ profile, learn, insights: insights({ phases: { open: phase(85), mid: phase(80), end: phase(70) } }), mistakes: 0 });
    expect(plan.goals.find((goal) => goal.kind === 'endgames')).toMatchObject({ reason: 'phaseEnd' });
    expect(target(plan, 'endgames')).toBeGreaterThan(target(base, 'endgames'));
    expect(diagnose(insights({ phases: { open: phase(80), mid: phase(79), end: phase(78) } })).phase).toBeNull();
  });
  it('capivaradas, erros pendentes e derrotas no tempo entram no plano', () => {
    const plan = buildWeek({
      profile,
      learn,
      insights: insights({ perGame: { blunder: 3, mistake: 1, inaccuracy: 1 }, timing: { blitz: { ...emptyTiming(), games: 10, losses: 10, timeLosses: 5 } } }),
      mistakes: 4,
    });
    expect(plan.goals.find((goal) => goal.kind === 'puzzles')?.reason).toBe('blunders');
    expect(plan.goals.find((goal) => goal.kind === 'games')?.reason).toBe('time');
    expect(target(plan, 'mistakes')).toBe(4);
    expect(target(base, 'mistakes')).toBe(0);
  });
  it('com o curso inteiro feito, não cobra lição', () => {
    const done = { ...learn, lessons: new Map(LESSONS.map((lesson) => [lesson.id, { done: true }])) } as unknown as LearnState;
    expect(target(buildWeek({ profile: { ...profile, placedLevel: 4 }, learn: done, insights: null, mistakes: 0 }), 'lessons')).toBe(0);
  });
});

describe('conclusões sobre as partidas', () => {
  const weak = { phases: { open: phase(85), mid: phase(80), end: phase(60) }, perGame: { blunder: 3, mistake: 1, inaccuracy: 1 } };
  const opening = (games: number, score: number, color: 'w' | 'b' = 'w') => ({ name: { pt: 'X', en: `X${games}${score}${color}` }, color, fen: '', games, score });
  it('com menos de dez partidas analisadas não aponta fraqueza e diz quantas faltam', () => {
    expect(diagnose(insights({ ...weak, analyzed: 9 }))).toMatchObject({ missing: 1, phase: null, blunders: false, openings: [] });
    expect(diagnose(insights(weak))).toMatchObject({ missing: 0, phase: { worst: 'end', best: 'open' }, blunders: true });
  });
  it('abertura só é fraca com partidas suficientes, contra o que a pessoa faz com a mesma cor', () => {
    expect(diagnose(insights({ openings: [opening(4, 0)] })).openings).toEqual([]);
    expect(diagnose(insights({ openings: [opening(12, 0.2), opening(20, 0.6)] })).openings.map((item) => item.games)).toEqual([12]);
    // quem perde quase tudo de brancas não tem um problema só com esta abertura
    expect(diagnose(insights({ openings: [opening(10, 0.3), opening(20, 0.3), opening(30, 0.8, 'b')] })).openings).toEqual([]);
  });
});

describe('andamento', () => {
  it('soma só os dias da semana, e registro antigo sem os campos novos vale', () => {
    const plan: WeekPlan = { start: '2026-12-21', level: 1, minutes: 30, goals: [{ kind: 'puzzles', target: 20 }, { kind: 'endgames', target: 2 }] };
    const { endgames: _e, openings: _o, ...old } = EMPTY_DAY;
    const days = new Map<string, DayLog>([
      ['2026-12-20', { ...EMPTY_DAY, puzzles: 50 }],
      ['2026-12-21', { ...old, puzzles: 8 } as DayLog],
      ['2026-12-23', { ...EMPTY_DAY, puzzles: 30, endgames: 1 }],
    ]);
    const progress = weekProgress(plan, days);
    expect(progress.goals.map((goal) => goal.done)).toEqual([38, 1]);
    expect(progress.studied).toBe(2);
    expect(progress.ratio).toBeCloseTo(0.75);
  });
});
