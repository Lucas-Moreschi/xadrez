import type { Side } from '../chess/clock';
import type { Insights, OpeningStat } from './insights';
import { hasTimeProblem, mainRhythm, type TimingStats } from './timing';

// O que dá para concluir das partidas da pessoa, e com quantas partidas. O plano da semana, os conselhos
// e a tela Progresso usam só estas regras: assim uma tela não diz o contrário da outra.

/** Com menos partidas analisadas que isto, uma semana ruim parece um defeito. */
export const MIN_GAMES = 10;
/** Partidas com a mesma abertura e a mesma cor. */
export const MIN_OPENING_GAMES = 8;
const MIN_PHASE_MOVES = 60;
const PHASE_GAP = 5;

export type PhaseName = 'open' | 'mid' | 'end';

export interface Diagnosis {
  /** ainda faltam partidas analisadas para concluir alguma coisa; 0 se já dá */
  missing: number;
  /** a fase em que a pessoa joga claramente pior */
  phase: { worst: PhaseName; best: PhaseName } | null;
  /** entrega peças com frequência */
  blunders: boolean;
  /** perde muitas partidas no relógio */
  time: TimingStats | null;
  /** aberturas em que pontua claramente menos do que nas outras partidas da mesma cor */
  openings: OpeningStat[];
}

function weakOpenings(openings: readonly OpeningStat[]): OpeningStat[] {
  const total = (color: Side) => {
    const own = openings.filter((item) => item.color === color);
    const games = own.reduce((sum, item) => sum + item.games, 0);
    return games ? own.reduce((sum, item) => sum + item.score * item.games, 0) / games : 0.5;
  };
  const usual = { w: total('w'), b: total('b') };
  return openings
    .filter(({ games, score, color }) => {
      if (games < MIN_OPENING_GAMES || score >= 0.4) return false;
      const expected = Math.max(0.3, usual[color]);
      return (expected - score) / Math.sqrt((expected * (1 - expected)) / games) >= 1.6;
    })
    .sort((a, b) => a.score - b.score);
}

export function diagnose(insights: Insights | null): Diagnosis {
  const none: Diagnosis = { missing: MIN_GAMES, phase: null, blunders: false, time: null, openings: [] };
  if (!insights) return none;
  // O relógio e o resultado não dependem da análise.
  const rhythm = mainRhythm(insights.timing);
  const timing = rhythm && insights.timing[rhythm];
  const time = timing && hasTimeProblem(timing) ? timing : null;
  if (insights.analyzed < MIN_GAMES) return { ...none, missing: MIN_GAMES - insights.analyzed, time };

  const phases = (['open', 'mid', 'end'] as const).filter((phase) => insights.phases[phase].moves >= MIN_PHASE_MOVES && insights.phases[phase].accuracy !== null);
  const ranked = [...phases].sort((a, b) => insights.phases[a].accuracy! - insights.phases[b].accuracy!);
  const [worst, best] = [ranked[0], ranked[ranked.length - 1]];
  const gap = ranked.length >= 2 ? insights.phases[best].accuracy! - insights.phases[worst].accuracy! : 0;
  return { missing: 0, phase: gap >= PHASE_GAP ? { worst, best } : null, blunders: insights.perGame.blunder >= 1.5, time, openings: weakOpenings(insights.openings) };
}
