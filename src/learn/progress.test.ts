import { describe, expect, it } from 'vitest';
import { needed, scheduleReview } from './progress';

const DAY = 24 * 60 * 60 * 1000;

describe('revisão espaçada', () => {
  it('começa em um dia e sobe só quando a revisão está na data', () => {
    const first = scheduleReview(undefined, true, 0)!;
    expect(first).toEqual({ stage: 0, due: DAY });
    expect(scheduleReview(first, true, 1000)).toBe(first);
    expect(scheduleReview(first, true, DAY)).toEqual({ stage: 1, due: 4 * DAY });
  });
  it('reprovar traz de volta no dia seguinte; quem nunca passou não entra na fila', () => {
    expect(scheduleReview({ stage: 3, due: 50 * DAY }, false, 0)).toEqual({ stage: 2, due: DAY });
    expect(scheduleReview(undefined, false, 0)).toBeUndefined();
  });
});

describe('nota da prova', () => {
  it('com quatro ou cinco perguntas um erro ainda passa; nas maiores valem os 80%', () => {
    expect([1, 3, 4, 5, 6, 7, 8, 10].map(needed)).toEqual([1, 3, 3, 4, 5, 6, 7, 8]);
  });
});
