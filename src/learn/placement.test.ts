import { describe, expect, it } from 'vitest';
import { LEVELS, loadLesson } from './catalog';
import { standsAlone } from './draw';
import { passedLevel, PER_LEVEL, placementQuestions, POOL, settled } from './placement';

const answers = (pattern: string) => [...pattern].map((char) => char === '1');

describe('nivelamento', () => {
  it('toda lição da lista existe no nível dela e tem pergunta que faz sentido sozinha', async () => {
    for (const level of LEVELS) {
      expect(POOL[level].length).toBeGreaterThanOrEqual(PER_LEVEL * 2);
      for (const id of POOL[level]) {
        const lesson = await loadLesson(id);
        expect([id, lesson?.level, lesson?.test.some(standsAlone)]).toEqual([id, level, true]);
      }
    }
  });
  it('sorteia perguntas diferentes a cada vez, e as mesmas para a mesma semente', async () => {
    const [a, b, again] = await Promise.all([placementQuestions(1, 3), placementQuestions(1, 4), placementQuestions(1, 3)]);
    expect(a).toHaveLength(PER_LEVEL);
    expect(a).toEqual(again);
    expect(a).not.toEqual(b);
  });
  it('uma ou duas falhas não derrubam o nível; três derrubam', () => {
    expect(passedLevel(answers('011111'))).toBe(true);
    expect(passedLevel(answers('010111'))).toBe(true);
    expect(passedLevel(answers('010101'))).toBe(false);
  });
  it('para de perguntar quando já está decidido', () => {
    expect(settled(answers('111'))).toBe(false);
    expect(settled(answers('1111'))).toBe(true);
    expect(settled(answers('00'))).toBe(false);
    expect(settled(answers('000'))).toBe(true);
  });
});
