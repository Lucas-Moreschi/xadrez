import { expect, it } from 'vitest';
import { mouthAt } from './mouth';

it('lê três medidas por letra e fecha a boca no fim da fala', () => {
  // b = 0,1,2,3 em base 4: "b" é 27 = 1·16 + 2·4 + 3
  const at = (frame: number) => mouthAt('bA', frame / 12 + 0.01);
  expect([0, 1, 2, 3, 4, 5].map(at)).toEqual([1, 2, 3, 0, 0, 0]);
  expect(at(40)).toBe(0);
});
