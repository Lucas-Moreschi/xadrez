import { describe, expect, it } from 'vitest';
import { gameKey, parsePgn } from '../chess/pgn';
import { lessonsOf } from '../learn/catalog';
import type { LearnState } from '../learn/progress';
import { DEFAULT_PROFILE } from '../storage/profile';
import { EMPTY_DAY, type Activity, type DayLog } from './day';
import { learningMoves, lessonMinutes, nextMistake, pendingMistakes, planToday, UNIT, type MistakeRecord } from './plan';
import type { Insights } from './insights';
import { buildWeek, STUDY_DAYS, weekDays } from './week';

const learned = (done: number) => ({ loaded: true, lessons: new Map(lessonsOf(0).slice(0, done).map((lesson) => [lesson.id, { done: true }])), reviews: new Map() }) as unknown as LearnState;
const never = { ...DEFAULT_PROFILE, placedLevel: 0 };
const kinds = (learn: LearnState, profile = never) => buildWeek({ profile, learn, insights: null, mistakes: 0 }).goals.map((goal) => goal.kind);

describe('quem nunca jogou', () => {
  it('só tem lições até aprender a mover as peças', () => {
    expect(learningMoves(never, learned(8))).toBe(true);
    expect(kinds(learned(0))).toEqual(['lessons']);
  });
  it('depois disso ganha problemas e partidas, mas ainda não finais e aberturas', () => {
    expect(learningMoves(never, learned(9))).toBe(false);
    expect(kinds(learned(9))).toEqual(expect.arrayContaining(['lessons', 'games', 'puzzles']));
    expect(kinds(learned(9))).not.toEqual(expect.arrayContaining(['endgames']));
    expect(kinds(learned(9))).not.toEqual(expect.arrayContaining(['openings']));
  });
  it('quem já resolve problemas não volta para o começo', () => {
    expect(learningMoves({ ...never, puzzle: { r: 900, n: 30 } }, learned(0))).toBe(false);
  });
});

describe('quem ainda não sabe mover as peças', () => {
  it('continua nas lições mesmo abrindo um problema ou pulando as boas-vindas', () => {
    expect(learningMoves({ ...never, puzzle: { r: 580, n: 1 } }, learned(0))).toBe(true);
    expect(learningMoves({ ...DEFAULT_PROFILE, placedLevel: null }, learned(0))).toBe(true);
  });
  it('quem tem conta no Chess.com, disse que sabe ou já jogou algumas partidas não', () => {
    expect(learningMoves({ ...never, chesscom: 'alguem' }, learned(0))).toBe(false);
    expect(learningMoves({ ...never, knowsRules: true }, learned(0))).toBe(false);
    expect(learningMoves({ ...never, bots: { ...never.bots, rapid: { r: 500, n: 3 } } }, learned(0))).toBe(false);
  });
});

describe('sessão do dia', () => {
  const MONDAY = new Date(2026, 11, 21, 12).getTime();
  const DAY = 86_400_000;
  const cost = (kind: Activity, level: number) => (kind === 'lessons' ? lessonMinutes(level) : UNIT[kind]);

  /** Uma semana em que a pessoa cumpre a sessão de cada dia, com um erro novo e uma revisão por dia. */
  function simulate(level: number, minutes: number) {
    const profile = { ...DEFAULT_PROFILE, placedLevel: level, knowsRules: true, minutesPerDay: minutes };
    const learn = { ...learned(0), reviews: new Map([['a', { due: 0, stage: 0 }], ['b', { due: 0, stage: 0 }]]) } as unknown as LearnState;
    const week = buildWeek({ profile, learn, insights: null, mistakes: 6, now: MONDAY });
    const days = new Map<string, DayLog>();
    const sessions = weekDays(week.start).slice(0, STUDY_DAYS).map((key, i) => {
      const input = { profile, learn, days, week, puzzles: new Map(), mistakes: 6, now: MONDAY + i * DAY };
      const plan = planToday(input);
      // Fazer uma parte não muda o resto da lista.
      const first = plan[plan.length - 1];
      days.set(key, { ...EMPTY_DAY, [first.kind]: first.target });
      if (first.kind !== 'reviews' && first.kind !== 'mistakes') expect(planToday(input)).toEqual(plan);
      days.set(key, { ...EMPTY_DAY, ...Object.fromEntries(plan.map((item) => [item.kind, item.target])) });
      return plan;
    });
    return { week, sessions, days };
  }

  it('cabe no tempo, traz partidas até com 15 minutos e cumpre a semana', () => {
    for (const level of [0, 1, 2, 3, 4]) {
      for (const minutes of [15, 30, 60]) {
        const name = `nível ${level}, ${minutes} min`;
        const { week, sessions, days } = simulate(level, minutes);
        for (const plan of sessions) {
          const time = plan.reduce((sum, item) => sum + item.target * cost(item.kind, week.level), 0);
          // Uma lição longa pode passar do tempo de quem tem só 15 minutos; o resto não.
          expect(time, name).toBeLessThanOrEqual(Math.max(minutes + 1, lessonMinutes(level) + 6));
          expect(time, name).toBeGreaterThanOrEqual(minutes * 0.75);
        }
        const with_ = (kind: Activity) => sessions.filter((plan) => plan.some((item) => item.kind === kind)).length;
        expect(with_('games'), name).toBeGreaterThanOrEqual(2);
        expect(with_('lessons'), name).toBeGreaterThanOrEqual(1);
        if (level > 0) {
          // Com 15 minutos e uma revisão por dia não cabe tudo toda semana, mas finais ou aberturas aparecem.
          expect(with_('endgames') + with_('openings'), name).toBeGreaterThanOrEqual(1);
          if (minutes > 15) expect(Math.min(with_('endgames'), with_('openings')), name).toBeGreaterThanOrEqual(1);
        }
        for (const goal of week.goals.filter((item) => minutes > 15 && item.kind !== 'mistakes')) {
          const done = [...days.values()].reduce((sum, log) => sum + log[goal.kind], 0);
          expect(done / goal.target, `${name}, ${goal.kind} ${done}/${goal.target}`).toBeGreaterThanOrEqual(0.5);
        }
      }
    }
  });
  it('quem aprende a mover as peças recebe só lições, quantas couberem', () => {
    const day = (minutes: number) => {
      const profile = { ...never, minutesPerDay: minutes };
      const learn = learned(0);
      return planToday({ profile, learn, days: new Map(), week: buildWeek({ profile, learn, insights: null, mistakes: 0, now: MONDAY }), puzzles: new Map(), mistakes: 0, now: MONDAY });
    };
    expect(day(15)).toEqual([{ kind: 'lessons', target: 1 }]);
    expect(day(30)).toEqual([{ kind: 'lessons', target: 3 }]);
  });
});

describe('seus erros voltam', () => {
  const DAY = 86_400_000;
  const insights = { mistakes: [{ id: 'g:3' }] } as unknown as Insights;
  const waiting = (record: MistakeRecord | undefined, now: number) => pendingMistakes(insights, new Map(record ? [['g:3', record]] : []), now).length === 1;
  it('só saem depois de acertos em três dias', () => {
    let now = 0;
    let record: MistakeRecord | undefined;
    for (const days of [1, 3, 10]) {
      expect(waiting(record, now)).toBe(true);
      record = nextMistake(record, true, now);
      expect(waiting(record, now + DAY / 4)).toBe(false);
      now += days * DAY;
    }
    record = nextMistake(record, true, now);
    expect(waiting(record, now + 100 * DAY)).toBe(false);
  });
  it('errar recomeça a contagem no dia seguinte; acertar duas vezes no mesmo dia conta uma', () => {
    const first = nextMistake(undefined, true, 0);
    expect(nextMistake(first, true, 1000)).toMatchObject({ stage: 1, due: first.due });
    const missed = nextMistake(first, false, DAY);
    expect(missed.stage).toBe(0);
    expect(waiting(missed, DAY + 1000)).toBe(false);
    expect(waiting(missed, 2 * DAY)).toBe(true);
  });
  it('quem já tinha acertado antes desta regra não vê o erro de novo', () => {
    expect(waiting({ solved: 1, tries: 1, at: 0 }, DAY)).toBe(false);
    expect(waiting({ solved: 0, tries: 2, at: 0 }, DAY)).toBe(true);
  });
});

describe('gameKey', () => {
  const pgn = (white: string, moves: string) => gameKey(parsePgn(`[White "${white}"]\n[Black "Beto"]\n[Date "2026.12.01"]\n[Result "*"]\n\n${moves} *`));
  it('reconhece a mesma partida e separa as diferentes', () => {
    expect(pgn('Ana', '1. e4 e5')).toBe(pgn('Ana', '1. e4 {comentário} e5'));
    expect(pgn('Ana', '1. e4 e5')).not.toBe(pgn('Lia', '1. e4 e5'));
    expect(pgn('Ana', '1. e4 e5')).not.toBe(pgn('Ana', '1. e4 c5'));
  });
});
