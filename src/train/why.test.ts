import { describe, expect, it } from 'vitest';
import type { Explanation } from '../analysis/explain';
import type { I18n } from '../i18n';
import { punishment, spoils, whyText } from './why';

const explanation = (kind: string, punish: string[]) => ({ kind, data: {}, punish }) as unknown as Explanation;

describe('a resposta que castiga', () => {
  // o cavalo foi para d5, onde o peão de e6 captura
  const after = '4k3/8/4p3/3N4/8/8/8/4K3 b - - 0 1';
  it('uma captura se explica num lance só', () => {
    expect(punishment(after, explanation('enPrise', ['e6d5', 'e1e2', 'e8e7']), 40)).toEqual(['e6d5']);
  });
  it('o ataque duplo precisa dos lances seguintes', () => {
    expect(punishment(after, explanation('fork', ['e6d5', 'e1e2', 'e8e7', 'e2e3']), 40)).toEqual(['e6d5', 'e1e2', 'e8e7']);
  });
  it('sem perda, sem castigo', () => {
    expect(punishment(after, explanation('enPrise', ['e6d5']), 2)).toEqual([]);
    expect(punishment(after, null, 40)).toEqual([]);
  });
  it('quando só se deixou de ganhar, nada é mostrado, para não entregar a resposta', () => {
    expect(spoils('missedMate1')).toBe(true);
    expect(punishment(after, explanation('missedMate1', ['e6d5']), 40)).toEqual([]);
    const i18n = { t: (key: string) => key } as unknown as I18n;
    expect(whyText({ explanation: explanation('missedMate1', []), loss: 40, punish: [] }, i18n, false)).toBe('why.missed');
  });
});
