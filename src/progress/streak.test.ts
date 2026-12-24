import { describe, expect, it } from 'vitest';
import { EMPTY_DAY, lastDays } from './day';
import { dayKey, shiftDay, streakAlive } from './streak';

describe('dias de estudo', () => {
  it('ontem é a data anterior, inclusive na virada do mês, do ano e perto da meia-noite', () => {
    expect(dayKey(shiftDay(new Date(2027, 0, 1, 0, 1).getTime(), -1).getTime())).toBe('2026-12-31');
    expect(dayKey(shiftDay(new Date(2026, 2, 1, 23, 59).getTime(), -1).getTime())).toBe('2026-02-28');
  });
  it('nenhuma data se repete no gráfico, mesmo com mudança de horário no meio', () => {
    // 23:30 no dia em que o relógio volta uma hora em Nova York; em outros fusos o teste vale igual
    for (const now of [new Date(2026, 10, 1, 23, 30), new Date(2026, 2, 8, 0, 30)]) {
      const keys = lastDays(new Map([[dayKey(now.getTime()), { ...EMPTY_DAY, puzzles: 1 }]]), 35, now.getTime()).map((day) => day.key);
      expect(new Set(keys).size).toBe(35);
      expect(keys.at(-1)).toBe(dayKey(now.getTime()));
    }
  });
  it('sequência parada há dois dias não está mais viva', () => {
    const now = new Date(2026, 11, 24, 9).getTime();
    expect(streakAlive({ days: 5, last: '2026-12-23' }, now)).toBe(true);
    expect(streakAlive({ days: 5, last: '2026-12-22' }, now)).toBe(false);
    expect(streakAlive({ days: 0, last: '' }, now)).toBe(false);
  });
});
