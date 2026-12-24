import { describe, expect, it } from 'vitest';
import { calibrationFor, isMeasured, MIN_ANCHORS, NO_CALIBRATION, nextCalibration, shownRating, type Calibration, type Calibrations } from './calibration';

describe('calibração por ritmo', () => {
  const all: Calibrations = { ...NO_CALIBRATION, blitz: { offset: -50, n: 30 }, rapid: { offset: 120, n: MIN_ANCHORS - 1 } };

  it('sem partidas suficientes no ritmo, vale o número do blitz', () => {
    for (const rhythm of ['bullet', 'blitz', 'rapid', 'classical'] as const) {
      expect(isMeasured(all, rhythm)).toBe(false);
      expect(shownRating(1000, calibrationFor(all, rhythm))).toBe(950);
    }
  });
  it('com partidas suficientes, o ritmo ganha o próprio número sem mexer nos outros', () => {
    const measured = { ...all, rapid: { offset: 120, n: MIN_ANCHORS } };
    expect(shownRating(1000, calibrationFor(measured, 'rapid'))).toBe(1120);
    expect(shownRating(1000, calibrationFor(measured, 'blitz'))).toBe(950);
    expect(shownRating(1000, calibrationFor(measured, 'classical'))).toBe(950);
  });
  it('perder mais do que o rating prevê sobe o bot, até o limite', () => {
    let value: Calibration = { offset: 0, n: 0 };
    for (let i = 0; i < 10; i++) value = nextCalibration(value, 1000, 1000, 0);
    expect(value.offset).toBeGreaterThan(50);
    expect(value.n).toBe(10);
    for (let i = 0; i < 500; i++) value = nextCalibration(value, 3000, 400, 0);
    expect(value.offset).toBe(300);
  });
});
