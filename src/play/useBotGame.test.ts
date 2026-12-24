import { describe, expect, it } from 'vitest';
import { playedAt } from '../pages/Games';
import { mergeProfile } from '../storage/merge';
import { cleanProfile } from '../storage/profileShape';
import { botRatingOf } from './useBotGame';

describe('pontuação contra bots', () => {
  it('sem relógio tem pontuação própria e não mexe em Rápidas', () => {
    const profile = cleanProfile({ bots: { rapid: { r: 900, rd: 80, n: 12 } } });
    expect(botRatingOf(profile, 'none').r).toBe(900); // parte do que já se sabe
    const played = cleanProfile({ ...profile, untimed: { r: 1040, rd: 90, n: 3 } });
    expect(botRatingOf(played, 'none').r).toBe(1040);
    expect(botRatingOf(played, '10+0').r).toBe(900);
  });
  it('partidas sem relógio feitas em dois aparelhos se juntam', () => {
    const played = (n: number) => cleanProfile({ untimed: { r: 700, rd: 90, n } });
    expect(mergeProfile(played(2), played(3), played(4), 'local').untimed?.n).toBe(5);
    expect(mergeProfile(cleanProfile({}), played(1), cleanProfile({}), 'local').untimed?.n).toBe(1);
  });
  it('perfil antigo, sem o campo, continua abrindo', () => {
    expect(cleanProfile({}).untimed).toBeUndefined();
  });
});

describe('data da partida importada', () => {
  it('só vale completa e no passado', () => {
    expect(new Date(playedAt('2024.03.05')!).getFullYear()).toBe(2024);
    expect(playedAt('2024.??.??')).toBeNull();
    expect(playedAt(undefined)).toBeNull();
    expect(playedAt('2999.01.01')).toBeNull();
  });
});
