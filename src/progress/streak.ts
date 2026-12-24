import { updateProfile } from '../storage/profile';

export const dayKey = (time = Date.now()): string => {
  const date = new Date(time);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
};

/**
 * Conta o dia de hoje como dia de estudo. Chamado sempre que o usuário termina alguma atividade
 * (lição, problema, partida). Dias seguidos aumentam a sequência; um dia pulado recomeça do 1.
 */
export function touchStreak(now = Date.now()): Promise<unknown> {
  const today = dayKey(now);
  return updateProfile((profile) => {
    const { streak } = profile;
    if (streak.last === today) return {};
    const yesterday = dayKey(now - 24 * 60 * 60 * 1000);
    const days = streak.last === yesterday ? streak.days + 1 : 1;
    return { streak: { days, best: Math.max(streak.best, days), last: today } };
  });
}
