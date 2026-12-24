import { useEffect, useMemo, useState } from 'react';
import { refreshSiteRatings } from '../account/siteRatings';
import { useLearnState } from '../learn/progress';
import { getData, listData, onDataChange } from '../storage/data';
import { listGames, type SavedGame } from '../storage/games';
import { updateProfile, useProfile } from '../storage/profile';
import { usePuzzleHistory } from '../train/history';
import { newAchievements } from './achievements';
import { useDays } from './day';
import { useInsights } from './insights';
import { pendingMistakes, type MistakeRecord } from './plan';

/** Tudo o que as telas Início e Evoluir precisam saber do jogador, num lugar só. */
export function useProgress() {
  const profile = useProfile();
  const learn = useLearnState();
  const puzzles = usePuzzleHistory();
  const days = useDays();
  const insights = useInsights();
  const [records, setRecords] = useState<Map<string, MistakeRecord>>(new Map());
  const [games, setGames] = useState<SavedGame[] | null>(null);
  const [rushBest, setRushBest] = useState(0);

  useEffect(() => {
    let alive = true;
    const load = () =>
      void listData<MistakeRecord>('train').then((rows) => {
        if (alive) setRecords(new Map(rows.filter(([key]) => key.startsWith('mistake:')).map(([key, value]) => [key.slice(8), value])));
      });
    load();
    void listGames().then((list) => alive && setGames(list));
    void Promise.all([getData<{ best: number }>('train', 'rush:3'), getData<{ best: number }>('train', 'rush:5')]).then(
      ([three, five]) => alive && setRushBest(Math.max(three?.best ?? 0, five?.best ?? 0)),
    );
    void refreshSiteRatings().catch(() => undefined);
    const stop = onDataChange((ns) => ns === 'train' && load());
    return () => {
      alive = false;
      stop();
    };
  }, []);

  const mistakes = useMemo(() => pendingMistakes(insights, records), [insights, records]);

  const achievements = useMemo(() => ({ profile, learn, games: games ?? [], rushBest, analyzed: insights?.analyzed ?? 0 }), [profile, learn, games, rushBest, insights]);

  // Conquistas novas são gravadas assim que os dados mostram que foram alcançadas.
  useEffect(() => {
    if (!learn.loaded || !games || !insights) return;
    const fresh = newAchievements(achievements);
    if (Object.keys(fresh).length > 0) void updateProfile((latest) => ({ achievements: { ...fresh, ...latest.achievements } }));
  }, [achievements, learn, games, insights]);

  return { achievements, profile, learn, puzzles, days, insights, mistakes, games, ready: learn.loaded && days.loaded };
}
