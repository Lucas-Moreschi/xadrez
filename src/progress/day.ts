import { useEffect, useState } from 'react';
import { listData, onDataChange, putData, updateData } from '../storage/data';
import { loadProfile } from '../storage/profile';
import { dayKey, touchStreak } from './streak';

/** O que o jogador fez em um dia. É disso que saem a sessão diária e o gráfico da semana. */
export interface DayLog {
  lessons: number;
  reviews: number;
  puzzles: number;
  /** problemas errados refeitos */
  redone: number;
  /** erros das próprias partidas treinados */
  mistakes: number;
  games: number;
  /** outros treinos: visão, cálculo, adivinhe o lance (e, nos registros antigos, também finais e aberturas) */
  drills: number;
  endgames: number;
  openings: number;
}

export type Activity = keyof DayLog;

export const EMPTY_DAY: DayLog = { lessons: 0, reviews: 0, puzzles: 0, redone: 0, mistakes: 0, games: 0, drills: 0, endgames: 0, openings: 0 };

/** Registra uma atividade concluída hoje e conta o dia na sequência de estudo. */
export async function logActivity(kind: Activity, amount = 1, now = Date.now()): Promise<void> {
  await updateData<DayLog>('train', `day:${dayKey(now)}`, EMPTY_DAY, (day) => ({ ...EMPTY_DAY, ...day, [kind]: (day[kind] ?? 0) + amount }));
  await touchStreak(now);
  await snapshotRatings(now);
}

/** Os ratings do jogador num dia: é a série que a tela Evoluir desenha. */
export interface RatingSnapshot {
  puzzle: number;
  bullet?: number;
  blitz?: number;
  rapid?: number;
  classical?: number;
  site?: number;
}

export async function snapshotRatings(now = Date.now()): Promise<void> {
  const profile = await loadProfile();
  const played = (rhythm: 'bullet' | 'blitz' | 'rapid' | 'classical') => (profile.bots[rhythm].n > 0 ? profile.bots[rhythm].r : undefined);
  const snapshot: RatingSnapshot = {
    puzzle: profile.puzzle.r,
    bullet: played('bullet'),
    blitz: played('blitz'),
    rapid: played('rapid'),
    classical: played('classical'),
    site: profile.siteRatings?.blitz,
  };
  await putData('train', `snap:${dayKey(now)}`, snapshot);
}

export const totalOf = (day: DayLog): number => Object.values(day).reduce((sum, value) => sum + value, 0);

/** Os registros por dia ("2026-12-24" -> o que foi feito), atualizados sozinhos. */
export function useDays(): { loaded: boolean; days: Map<string, DayLog>; snapshots: Array<[string, RatingSnapshot]> } {
  const [state, setState] = useState<{ loaded: boolean; days: Map<string, DayLog>; snapshots: Array<[string, RatingSnapshot]> }>({ loaded: false, days: new Map(), snapshots: [] });
  useEffect(() => {
    let alive = true;
    const load = () =>
      void listData<DayLog | RatingSnapshot>('train').then((rows) => {
        if (!alive) return;
        const days = new Map<string, DayLog>();
        const snapshots: Array<[string, RatingSnapshot]> = [];
        for (const [key, value] of rows) {
          if (key.startsWith('day:')) days.set(key.slice(4), { ...EMPTY_DAY, ...(value as DayLog) });
          else if (key.startsWith('snap:')) snapshots.push([key.slice(5), value as RatingSnapshot]);
        }
        snapshots.sort((a, b) => a[0].localeCompare(b[0]));
        setState({ loaded: true, days, snapshots });
      });
    load();
    const stop = onDataChange((ns) => ns === 'train' && load());
    return () => {
      alive = false;
      stop();
    };
  }, []);
  return state;
}

/** Os últimos `count` dias, do mais antigo para hoje. */
export function lastDays(days: ReadonlyMap<string, DayLog>, count: number, now = Date.now()): Array<{ key: string; date: Date; log: DayLog }> {
  return Array.from({ length: count }, (_, i) => {
    const time = now - (count - 1 - i) * 24 * 60 * 60 * 1000;
    const key = dayKey(time);
    return { key, date: new Date(time), log: days.get(key) ?? EMPTY_DAY };
  });
}
