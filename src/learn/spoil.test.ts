import { describe, expect, it } from 'vitest';
import { ruined, undoLast } from './spoil';

describe('lance que estraga', () => {
  it('avisa quando o mate vira empate, mas não quando só ficou mais longo', () => {
    expect(ruined('mate', 100, 50)).toBe(true);
    expect(ruined('mate', 100, 97)).toBe(false);
    expect(ruined('promote', 95, 50)).toBe(true);
  });
  it('no empate, oscilação da conta não é erro; perder a posição é', () => {
    expect(ruined('draw', 50, 36)).toBe(false);
    expect(ruined('draw', 50, 10)).toBe(true);
  });
  it('depois do fim, desfaz o lance da pessoa e a resposta', () => {
    // afogou: o último lance foi dela
    expect(undoLast(5, false)).toBe(4);
    // levou mate: o último foi do adversário
    expect(undoLast(6, true)).toBe(4);
  });
});
