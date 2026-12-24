import { useEffect, useState } from 'react';
import { reviewGame, type GameAnalysis, type MoveClass, type Phase } from '../analysis/review';
import type { Side } from '../chess/clock';
import { replay } from '../chess/game';
import { parsePgn } from '../chess/pgn';
import type { Text } from '../i18n';
import { listData, onDataChange } from '../storage/data';
import { listGames, type SavedGame } from '../storage/games';
import { addMoves, addResult, emptyTiming, parseTimeControl, type Timing } from './timing';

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
  /** em que fase acontecem os erros graves (capivaradas e erros), em fração do total */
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

export function buildInsights(games: readonly SavedGame[], analyses: ReadonlyMap<string, GameAnalysis>): Insights {
  const mine = games.filter((game) => game.userColor && game.result !== '*');
  const phaseSum: Record<Phase, { weighted: number; moves: number }> = { open: { weighted: 0, moves: 0 }, mid: { weighted: 0, moves: 0 }, end: { weighted: 0, moves: 0 } };
  const errorCount: Record<Phase, number> = { open: 0, mid: 0, end: 0 };
  const counts = { blunder: 0, mistake: 0, inaccuracy: 0 };
  const results = { win: 0, draw: 0, loss: 0 };
  const openings = new Map<string, OpeningStat>();
  const mistakes: Mistake[] = [];
  const trend: Insights['trend'] = [];
  const timing: Timing = {};
  let analyzed = 0;
  let accuracySum = 0;

  for (const game of [...mine].sort((a, b) => a.createdAt - b.createdAt)) {
    const side = game.userColor!;
    const points = game.result === '1/2-1/2' ? 0.5 : (game.result === '1-0') === (side === 'w') ? 1 : 0;
    results[points === 1 ? 'win' : points === 0 ? 'loss' : 'draw'] += 1;

    const analysis = analyses.get(game.id);
    const time = parseTimeControl(/\[TimeControl "([^"]*)"\]/.exec(game.pgn)?.[1]);
    const timingStats = time ? (timing[time.rhythm] ??= emptyTiming()) : null;
    if (timingStats) addResult(timingStats, game, analysis?.positions[game.plies]);
    if (!analysis) continue;
    let review;
    let parsed;
    try {
      parsed = parsePgn(game.pgn);
      review = reviewGame(parsed, analysis);
    } catch {
      continue;
    }
    analyzed += 1;
    if (time && timingStats) addMoves(timingStats, parsed, review, side, time);
    const summary = review[side];
    accuracySum += summary.accuracy;
    trend.push({ at: game.createdAt, accuracy: summary.accuracy });
    for (const phase of PHASES) {
      const part = summary.phases[phase];
      if (part.accuracy !== null) {
        phaseSum[phase].weighted += part.accuracy * part.moves;
        phaseSum[phase].moves += part.moves;
      }
    }
    counts.blunder += summary.counts.blunder;
    counts.mistake += summary.counts.mistake;
    counts.inaccuracy += summary.counts.inaccuracy;

    if (review.opening) {
      const key = review.opening.name.en;
      const stat = openings.get(key) ?? { name: review.opening.name, fen: replay(review.opening.moves).fen(), games: 0, score: 0 };
      stat.games += 1;
      stat.score += points;
      openings.set(key, stat);
    }

    for (const move of review.moves) {
      if (move.side !== side || (move.class !== 'blunder' && move.class !== 'mistake')) continue;
      errorCount[move.phase] += 1;
      if (!move.bestSan || !move.bestUci) continue;
      const fen = move.ply === 1 ? parsed.startFen : parsed.moves[move.ply - 2]?.fen;
      if (!fen) continue;
      mistakes.push({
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
  }

  const errors = errorCount.open + errorCount.mid + errorCount.end;
  return {
    games: mine.length,
    analyzed,
    accuracy: analyzed ? accuracySum / analyzed : null,
    phases: {
      open: { accuracy: phaseSum.open.moves ? phaseSum.open.weighted / phaseSum.open.moves : null, moves: phaseSum.open.moves },
      mid: { accuracy: phaseSum.mid.moves ? phaseSum.mid.weighted / phaseSum.mid.moves : null, moves: phaseSum.mid.moves },
      end: { accuracy: phaseSum.end.moves ? phaseSum.end.weighted / phaseSum.end.moves : null, moves: phaseSum.end.moves },
    },
    perGame: {
      blunder: analyzed ? counts.blunder / analyzed : 0,
      mistake: analyzed ? counts.mistake / analyzed : 0,
      inaccuracy: analyzed ? counts.inaccuracy / analyzed : 0,
    },
    errorPhases: {
      open: errors ? errorCount.open / errors : 0,
      mid: errors ? errorCount.mid / errors : 0,
      end: errors ? errorCount.end / errors : 0,
    },
    results,
    openings: [...openings.values()].map((stat) => ({ ...stat, score: stat.score / stat.games })).sort((a, b) => b.games - a.games),
    mistakes: mistakes.sort((a, b) => b.at - a.at || b.loss - a.loss),
    trend,
    timing,
  };
}

export async function loadInsights(): Promise<Insights> {
  const [games, analyses] = await Promise.all([listGames(), listData<GameAnalysis>('analysis')]);
  return buildInsights(games, new Map(analyses));
}

/** O retrato atual, recalculado quando chega partida ou análise nova. */
export function useInsights(): Insights | null {
  const [insights, setInsights] = useState<Insights | null>(null);
  useEffect(() => {
    let alive = true;
    const load = () => void loadInsights().then((value) => alive && setInsights(value), () => undefined);
    load();
    const stop = onDataChange((ns) => (ns === 'analysis' || ns === 'game') && load());
    return () => {
      alive = false;
      stop();
    };
  }, []);
  return insights;
}
