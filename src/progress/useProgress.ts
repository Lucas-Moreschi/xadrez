import { useEffect, useMemo, useState } from 'react';
import { refreshSiteRatings } from '../account/siteRatings';
import { useLearnState } from '../learn/progress';
import { getData, listData, onDataChange } from '../storage/data';
import { listGames, type SavedGame } from '../storage/games';
import { loadProfile, useProfile } from '../storage/profile';
import { solvedCount, usePuzzleHistory } from '../train/history';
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
  // O perfil começa com valores padrão até o guardado chegar: nada de plano antes disso.
  const [read, setRead] = useState(false);

  useEffect(() => {
    let alive = true;
    const load = () =>
      void listData<MistakeRecord>('train').then((rows) => {
        if (alive) setRecords(new Map(rows.filter(([key]) => key.startsWith('mistake:')).map(([key, value]) => [key.slice(8), value])));
      });
    load();
    void loadProfile().then(() => alive && setRead(true));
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

  const solved = useMemo(() => solvedCount(puzzles.records), [puzzles.records]);
  const achievements = useMemo(() => ({ profile, learn, games: games ?? [], solved, rushBest, analyzed: insights?.analyzed ?? 0 }), [profile, learn, games, solved, rushBest, insights]);

  const ready = read && learn.loaded && days.loaded;

  return { achievements, profile, learn, puzzles, days, insights, mistakes, games, solved, ready };
}
