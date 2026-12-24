import { describe, expect, it } from 'vitest';
import { LESSONS } from '../learn/catalog';
import type { LearnState } from '../learn/progress';
import { DEFAULT_PROFILE } from '../storage/profile';
import { currentLevel, learningMoves, upNext } from './plan';

const learned = (ids: string[]) => ({ loaded: true, lessons: new Map(ids.map((id) => [id, { done: true }])), reviews: new Map() }) as unknown as LearnState;
const rules = { ...DEFAULT_PROFILE, placedLevel: 0, knowsRules: true };

describe('sabe as regras, mas perde peças', () => {
  it('começa pelas lições de não perder peças, depois faz o resto do nível 0, depois o nível 1', () => {
    const done: string[] = [];
    for (let i = 0; i < 6; i++) done.push(upNext(rules, learned(done))!.id);
    expect(done.map((id) => id.slice(0, 5))).toEqual(['n0-13', 'n0-19', 'n0-23', 'n0-24', 'n0-26', 'n0-14']);
    const level0 = LESSONS.filter((lesson) => lesson.level === 0 && lesson.order > 12).map((lesson) => lesson.id);
    expect(upNext(rules, learned(level0))!.id).toMatch(/^n1-01/);
    expect(currentLevel(rules, learned(level0))).toBe(1);
  });
  it('não fica preso às lições de movimento', () => {
    expect(learningMoves(rules, learned([]))).toBe(false);
    expect(learningMoves({ ...rules, knowsRules: false }, learned([]))).toBe(true);
  });
  it('quem não disse nada começa do começo', () => {
    expect(upNext({ ...DEFAULT_PROFILE, placedLevel: 0 }, learned([]))!.id).toMatch(/^n0-01/);
  });
});
