import { createStore, delMany, entries, setMany, type UseStore } from 'idb-keyval';
import { useSyncExternalStore } from 'react';
import { isError, REVIEW_RULES, reviewGame, type GameAnalysis, type MoveClass, type Phase } from '../analysis/review';
import type { Side } from '../chess/clock';
import { replay } from '../chess/game';
import { parsePgn } from '../chess/pgn';
import type { Text } from '../i18n';
import { getData, listChanges, onDataChange } from '../storage/data';
import { listGames, type SavedGame } from '../storage/games';
import type { Rhythm } from '../storage/profile';
import { addMoves, addResult, emptyTiming, mergeTiming, parseTimeControl, type Timing, type TimingStats } from './timing';

/** Um erro do próprio jogador, tirado de uma partida analisada: vira exercício em "Seus erros". */
export interface Mistake {
  id: string;
  gameId: string;
  /** 1 = primeiro lance das brancas */
  ply: number;
  side: Side;
  /** posição em que o erro foi cometido */
  fen: string;
  played: string;
  bestSan: string;
  bestUci: string;
  loss: number;
  phase: Phase;
  class: MoveClass;
  at: number;
}

export interface OpeningStat {
  name: Text;
  /** de que lado a pessoa jogou */
  color: Side;
  /** posição da abertura, para o tabuleirinho */
  fen: string;
  games: number;
  /** pontos feitos, de 0 a 1 */
  score: number;
}

/** O retrato do jogo de alguém, a partir das partidas analisadas em que sabemos de que lado ele jogou. */
export interface Insights {
  /** partidas na biblioteca em que o jogador é conhecido */
  games: number;
  analyzed: number;
  accuracy: number | null;
  phases: Record<Phase, { accuracy: number | null; moves: number }>;
  /** médias por partida */
  perGame: { blunder: number; mistake: number; inaccuracy: number };
  /** em que fase acontecem os erros, em fração do total */
  errorPhases: Record<Phase, number>;
  results: { win: number; draw: number; loss: number };
  openings: OpeningStat[];
  mistakes: Mistake[];
  /** precisão partida a partida, da mais antiga para a mais nova */
  trend: Array<{ at: number; accuracy: number }>;
  /** gestão de tempo por ritmo; só entram ritmos com partida de relógio */
  timing: Timing;
}

const PHASES: Phase[] = ['open', 'mid', 'end'];

/** O que uma partida analisada conta sobre a pessoa. É a parte cara da conta, por isso fica guardada (ver `loadInsights`). */
export interface GameFacts {
  /** null quando a partida acabou antes de a pessoa jogar */
  accuracy: number | null;
  phases: Record<Phase, { accuracy: number | null; moves: number }>;
  counts: { blunder: number; mistake: number; inaccuracy: number };
  errors: Record<Phase, number>;
  opening?: { name: Text; fen: string };
  mistakes: Mistake[];
  timing?: { rhythm: Rhythm; stats: TimingStats };
}

/** Lê e revê uma partida. Null se ela não puder ser lida. */
export function factsOf(game: SavedGame, analysis: GameAnalysis): GameFacts | null {
  const side = game.userColor!;
  let parsed;
  let review;
  try {
    parsed = parsePgn(game.pgn);
    review = reviewGame(parsed, analysis);
  } catch {
    return null;
  }
  const { accuracy, phases, counts } = review[side];
  const facts: GameFacts = {
    accuracy,
    phases,
    counts: { blunder: counts.blunder, mistake: counts.mistake + counts.miss, inaccuracy: counts.inaccuracy },
    errors: { open: 0, mid: 0, end: 0 },
    mistakes: [],
  };
  const time = timeOf(game);
  if (time) {
    const stats = emptyTiming();
    addResult(stats, game, analysis.positions[game.plies]);
    if (accuracy !== null) addMoves(stats, parsed, review, side, time);
    facts.timing = { rhythm: time.rhythm, stats };
  }
  if (review.opening) facts.opening = { name: review.opening.name, fen: replay(review.opening.moves).fen() };
  for (const move of review.moves) {
    if (move.side !== side || !isError(move.class)) continue;
    facts.errors[move.phase] += 1;
    const fen = move.ply === 1 ? parsed.startFen : parsed.moves[move.ply - 2]?.fen;
    if (!move.bestSan || !move.bestUci || !fen) continue;
    facts.mistakes.push({
      id: `${game.id}:${move.ply}`,
      gameId: game.id,
      ply: move.ply,
      side,
      fen,
      played: move.san,
      bestSan: move.bestSan,
      bestUci: move.bestUci,
      loss: move.loss,
      phase: move.phase,
      class: move.class,
      at: game.createdAt,
    });
  }
  return facts;
}

const timeOf = (game: SavedGame) => parseTimeControl(/\[TimeControl "([^"]*)"\]/.exec(game.pgn)?.[1]);

/** Junta o que cada partida contou. */
export function combine(games: readonly SavedGame[], facts: ReadonlyMap<string, GameFacts>): Insights {
  const mine = games.filter((game) => game.userColor && game.result !== '*');
  const phaseSum: Record<Phase, { weighted: number; moves: number }> = { open: { weighted: 0, moves: 0 }, mid: { weighted: 0, moves: 0 }, end: { weighted: 0, moves: 0 } };
  const errorCount: Record<Phase, number> = { open: 0, mid: 0, end: 0 };
  const counts = { blunder: 0, mistake: 0, inaccuracy: 0 };
  const results = { win: 0, draw: 0, loss: 0 };
  const openings = new Map<string, OpeningStat>();
  const mistakes: Mistake[] = [];
  const trend: Insights['trend'] = [];
  const timing: Timing = {};
  let accuracySum = 0;

  for (const game of [...mine].sort((a, b) => a.createdAt - b.createdAt)) {
    const side = game.userColor!;
    const points = game.result === '1/2-1/2' ? 0.5 : (game.result === '1-0') === (side === 'w') ? 1 : 0;
    results[points === 1 ? 'win' : points === 0 ? 'loss' : 'draw'] += 1;

    const own = facts.get(game.id);
    if (own?.timing) mergeTiming((timing[own.timing.rhythm] ??= emptyTiming()), own.timing.stats);
    else {
      const time = timeOf(game);
      if (time) addResult((timing[time.rhythm] ??= emptyTiming()), game);
    }
    if (!own || own.accuracy === null) continue;
    accuracySum += own.accuracy;
    trend.push({ at: game.createdAt, accuracy: own.accuracy });
    for (const phase of PHASES) {
      const part = own.phases[phase];
      if (part.accuracy !== null) {
        phaseSum[phase].weighted += part.accuracy * part.moves;
        phaseSum[phase].moves += part.moves;
      }
      errorCount[phase] += own.errors[phase];
    }
    counts.blunder += own.counts.blunder;
    counts.mistake += own.counts.mistake;
    counts.inaccuracy += own.counts.inaccuracy;
    if (own.opening) {
      const key = `${side}:${own.opening.name.en}`;
      const stat = openings.get(key) ?? { ...own.opening, color: side, games: 0, score: 0 };
      stat.games += 1;
      stat.score += points;
      openings.set(key, stat);
    }
    mistakes.push(...own.mistakes);
  }

  const analyzed = trend.length;
  const errors = errorCount.open + errorCount.mid + errorCount.end;
  const per = (value: number, total: number) => (total ? value / total : 0);
  const phase = ({ weighted, moves }: { weighted: number; moves: number }) => ({ accuracy: moves ? weighted / moves : null, moves });
  return {
    games: mine.length,
    analyzed,
    accuracy: analyzed ? accuracySum / analyzed : null,
    phases: { open: phase(phaseSum.open), mid: phase(phaseSum.mid), end: phase(phaseSum.end) },
    perGame: { blunder: per(counts.blunder, analyzed), mistake: per(counts.mistake, analyzed), inaccuracy: per(counts.inaccuracy, analyzed) },
    errorPhases: { open: per(errorCount.open, errors), mid: per(errorCount.mid, errors), end: per(errorCount.end, errors) },
    results,
    openings: [...openings.values()].map((stat) => ({ ...stat, score: stat.score / stat.games })).sort((a, b) => b.games - a.games),
    mistakes: mistakes.sort((a, b) => b.at - a.at || b.loss - a.loss),
    trend,
    timing,
  };
}

export function buildInsights(games: readonly SavedGame[], analyses: ReadonlyMap<string, GameAnalysis>): Insights {
  const facts = new Map<string, GameFacts>();
  for (const game of games) {
    const analysis = analyses.get(game.id);
    const own = game.userColor && analysis && factsOf(game, analysis);
    if (own) facts.set(game.id, own);
  }
  return combine(games, facts);
}

// ---------- o retrato guardado ----------

/** Muda quando `GameFacts` ou o jeito de contar muda. As regras de classificação têm o número delas. */
const FACTS = 1;

interface Kept {
  /** de que versão da partida, da análise e das regras a conta saiu */
  sign: string;
  facts: GameFacts | null;
}

// Banco à parte: é só um atalho de conta, que se refaz sozinho. Não vai para a conta da pessoa nem para a cópia de segurança.
let store: UseStore | null = null;
const cache = (): UseStore => (store ??= createStore('xadrez-contas', 'kv'));

let kept: Map<string, Kept> | null = null;

async function loadInsights(): Promise<Insights> {
  const [games, changes, saved] = await Promise.all([listGames(), listChanges(), kept ?? entries<string, Kept>(cache()).then((rows) => new Map(rows), () => new Map<string, Kept>())]);
  kept = saved;
  const stamps = new Map(changes.filter(([key, change]) => key.startsWith('analysis:') && !change.del).map(([key, change]) => [key.slice(9), change.t]));
  const facts = new Map<string, GameFacts>();
  let fresh: Array<[string, Kept]> = [];
  // Grava aos poucos: quem fecha a tela no meio da primeira conta não recomeça do zero.
  const save = () => {
    if (fresh.length) void setMany(fresh, cache()).catch(() => undefined);
    fresh = [];
  };
  const ids = new Set<string>();
  let rest = performance.now();
  for (const game of games) {
    const stamp = stamps.get(game.id);
    if (stamp === undefined || !game.userColor || game.result === '*') continue;
    ids.add(game.id);
    const sign = [FACTS, REVIEW_RULES, stamp, game.userColor, game.result, game.pgn.length].join(':');
    let own = saved.get(game.id);
    if (own?.sign !== sign) {
      const analysis = await getData<GameAnalysis>('analysis', game.id);
      own = { sign, facts: analysis ? factsOf(game, analysis) : null };
      saved.set(game.id, own);
      fresh.push([game.id, own]);
      // Muitas partidas novas de uma vez: a tela continua respondendo entre uma e outra.
      if (performance.now() - rest > 30) {
        save();
        await new Promise((resolve) => setTimeout(resolve));
        rest = performance.now();
      }
    }
    if (own.facts) facts.set(game.id, own.facts);
  }
  const gone = [...saved.keys()].filter((id) => !ids.has(id));
  for (const id of gone) saved.delete(id);
  save();
  if (gone.length) void delMany(gone, cache()).catch(() => undefined);
  return combine(games, facts);
}

let current: Insights | null = null;
let loading = false;
let stale = true;
let timer = 0;
const listeners = new Set<() => void>();

async function refresh() {
  if (loading) return;
  loading = true;
  while (stale) {
    stale = false;
    try {
      current = await loadInsights();
      for (const listener of [...listeners]) listener();
    } catch {
      // o banco falhou agora: a próxima mudança tenta de novo
    }
  }
  loading = false;
}

onDataChange((ns) => {
  if (ns !== 'analysis' && ns !== 'game') return;
  stale = true;
  window.clearTimeout(timer);
  // Uma importação grava dezenas de partidas em seguida: uma conta só, no fim.
  if (listeners.size > 0) timer = window.setTimeout(() => void refresh(), 400);
});

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  if (stale) void refresh();
  return () => listeners.delete(listener);
};

/** O retrato atual, o mesmo para todas as telas, refeito quando chega partida ou análise nova. */
export const useInsights = (): Insights | null => useSyncExternalStore(subscribe, () => current);
