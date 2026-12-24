import { describe, expect, it } from 'vitest';
import { CONVERTED, isCostly } from './judge';

describe('lance que custa caro', () => {
  it('avisa quando a chance cai muito', () => {
    expect(isCostly(92, 53)).toBe(true);
    expect(isCostly(52, 38)).toBe(true);
  });
  it('não avisa por oscilação pequena nem quando a posição continua ganha', () => {
    expect(isCostly(52, 45)).toBe(false);
    expect(isCostly(99, CONVERTED)).toBe(false);
  });
});
