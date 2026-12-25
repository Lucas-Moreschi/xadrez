import { describe, expect, it } from 'vitest';
import { swing, type Swing } from './sway';

const still: Swing = { angle: 0, speed: 0 };
const run = (from: Swing, squares: number, seconds: number, fps = 60) => {
  const angles = [from.angle];
  let now = from;
  for (let i = 0; i < seconds * fps; i++) angles.push((now = swing(now, squares, 1 / fps)).angle);
  return { now, angles };
};

describe('balanço da peça arrastada', () => {
  it('parada na mão, não se mexe', () => expect(run(still, 0, 1).now).toEqual(still));
  it('inclina para o lado do movimento, e mais quando ele é mais rápido', () => {
    const slow = run(still, 3, 0.5).now.angle;
    const fast = run(still, 9, 0.5).now.angle;
    expect(slow).toBeGreaterThan(1);
    expect(fast).toBeGreaterThan(slow * 2);
    expect(run(still, -9, 0.5).now.angle).toBeCloseTo(-fast);
  });
  it('por mais rápido que seja, não vira de lado', () => expect(Math.max(...run(still, 500, 2).angles)).toBeLessThan(30));
  it('quando a mão para, passa do centro, volta e sossega', () => {
    const { now, angles } = run(run(still, 9, 0.5).now, 0, 1.2);
    expect(Math.min(...angles)).toBeLessThan(-1);
    expect(Math.abs(now.angle)).toBeLessThan(0.3);
  });
  it('tela engasgada não faz a peça disparar', () => expect(Math.abs(swing(still, 500, 5).angle)).toBeLessThan(30));
});
