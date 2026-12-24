import { updateProfile } from '../storage/profile';

export const dayKey = (time = Date.now()): string => {
  const date = new Date(time);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
};

/** O dia do calendário `days` depois (ou antes, se negativo). Conta datas, e não 24 horas: no horário de verão o dia tem 23 ou 25. */
export function shiftDay(time: number, days: number): Date {
  const date = new Date(time);
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days, 12);
}

/** A sequência ainda vale: o último dia de estudo foi hoje ou ontem. */
export const streakAlive = (streak: { days: number; last: string }, now = Date.now()): boolean =>
  streak.days > 0 && (streak.last === dayKey(now) || streak.last === dayKey(shiftDay(now, -1).getTime()));

/**
 * Conta o dia de hoje como dia de estudo. Chamado sempre que o usuário termina alguma atividade
 * (lição, problema, partida). Dias seguidos aumentam a sequência; um dia pulado recomeça do 1.
 */
export function touchStreak(now = Date.now()): Promise<unknown> {
  const today = dayKey(now);
  return updateProfile((profile) => {
    const { streak } = profile;
    if (streak.last === today) return {};
    const yesterday = dayKey(shiftDay(now, -1).getTime());
    const days = streak.last === yesterday ? streak.days + 1 : 1;
    return { streak: { days, best: Math.max(streak.best, days), last: today } };
  });
}
