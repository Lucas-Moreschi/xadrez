import { Chess } from 'chess.js';
import { identifyOpening } from '../chess/openings';
import { parsePgn, type ParsedGame } from '../chess/pgn';
import { parseTimeControl } from '../progress/timing';
import { getGame, updateGame, type GameDigest, type SavedGame } from '../storage/games';
import type { GameReview, MoveClass } from './review';
import { REVIEW_RULES, reviewGame } from './review';
import { loadAnalysis } from './runner';

/** Resumo que a lista de partidas mostra e filtra, para não abrir cada análise. */
export function digestOf(parsed: ParsedGame, review: GameReview | null): GameDigest {
  const standard = parsed.startFen === new Chess().fen();
  const opening = standard ? identifyOpening(parsed.moves.map((move) => move.fen))?.opening.name : undefined;
  return {
    fen: parsed.moves.at(-1)?.fen ?? parsed.startFen,
    ...(opening ? { opening } : {}),
    ...(review ? { counts: { w: review.w.counts, b: review.b.counts }, rules: REVIEW_RULES } : {}),
  };
}

const round = (value: number | null) => (value === null ? null : Math.round(value * 10) / 10);

/** O que a partida guarda da análise: a precisão de cada lado e o resumo. */
export const summaryOf = (parsed: ParsedGame, review: GameReview): Pick<SavedGame, 'accuracy' | 'digest'> => ({
  accuracy: { w: round(review.w.accuracy), b: round(review.b.accuracy) },
  digest: digestOf(parsed, review),
});

/** A contagem foi feita com as regras de hoje? */
export const upToDate = (game: SavedGame) => game.digest?.counts !== undefined && game.digest.rules === REVIEW_RULES;

const incomplete = (game: SavedGame) => !game.digest || (game.accuracy !== undefined && !upToDate(game));

/** Completa o resumo das partidas guardadas antes de ele existir, uma por vez, sem travar a tela. Avisa a cada leva pronta. */
export async function fillDigests(games: readonly SavedGame[], onBatch: () => void, signal: AbortSignal): Promise<void> {
  let changed = 0;
  for (const { id } of games.filter(incomplete)) {
    await new Promise((resolve) => setTimeout(resolve));
    if (signal.aborted) return;
    try {
      const analysis = await loadAnalysis(id);
      const game = await getGame(id); // de novo: pode ter sido apagada ou analisada enquanto isso
      if (!game || !incomplete(game)) continue;
      const parsed = parsePgn(game.pgn);
      const complete = analysis && analysis.positions.length === parsed.moves.length + 1;
      if (game.digest && !complete) continue;
      const summary = complete ? summaryOf(parsed, reviewGame(parsed, analysis)) : { digest: digestOf(parsed, null) };
      await updateGame(id, (now) => (incomplete(now) ? { ...now, ...summary } : now));
      if (++changed % 15 === 0) onBatch();
    } catch {
      // PGN ilegível: o cartão fica sem tabuleiro
    }
  }
  if (changed > 0 && !signal.aborted) onBatch();
}

export type Outcome = 'win' | 'draw' | 'loss';

/** Como a partida terminou para o dono do app; null se não dá para saber de que lado ele jogou. */
export function outcomeOf(game: SavedGame): Outcome | null {
  if (!game.userColor || !['1-0', '0-1', '1/2-1/2'].includes(game.result)) return null;
  if (game.result === '1/2-1/2') return 'draw';
  return (game.result === '1-0') === (game.userColor === 'w') ? 'win' : 'loss';
}

/** Quantos lances de um tipo. Conta só os do dono do app, quando se sabe de que lado ele jogou. */
export function countOf(game: SavedGame, kind: MoveClass): number {
  const counts = game.digest?.counts;
  if (!counts) return 0;
  // contagem de antes de a classe existir não traz a chave
  const of = (side: 'w' | 'b') => counts[side][kind] ?? 0;
  return game.userColor ? of(game.userColor) : of('w') + of('b');
}

export const rhythmOfGame = (game: SavedGame): string | undefined => game.timeClass ?? parseTimeControl(/\[TimeControl "([^"]*)"\]/.exec(game.pgn)?.[1])?.rhythm;

export interface GameFilter {
  text: string;
  outcome: string;
  source: string;
  rhythm: string;
  kind: string;
  sort: string;
}

/** Sem acento e sem maiúscula: "indía" acha "Índia". */
const plain = (text: string) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/** `words` são os textos em que a busca procura (nomes como aparecem na tela, abertura, torneio). */
export function filterGames(games: readonly SavedGame[], filter: GameFilter, words: (game: SavedGame) => string[]): SavedGame[] {
  const text = plain(filter.text.trim());
  const kind = filter.kind as MoveClass | '';
  const found = games.filter(
    (game) =>
      (!filter.outcome || outcomeOf(game) === filter.outcome) &&
      (!filter.source || game.source === filter.source) &&
      (!filter.rhythm || rhythmOfGame(game) === filter.rhythm) &&
      (!kind || countOf(game, kind) > 0) &&
      (!text || words(game).some((word) => plain(word).includes(text))),
  );
  const accuracy = (game: SavedGame) => (game.accuracy ? (game.userColor ? game.accuracy[game.userColor] : Math.max(game.accuracy.w ?? 0, game.accuracy.b ?? 0)) : null) ?? -1;
  if (filter.sort === 'old') return found.reverse();
  if (filter.sort === 'accuracy') return found.sort((a, b) => accuracy(b) - accuracy(a));
  if (filter.sort === 'moves' && kind) return found.sort((a, b) => countOf(b, kind) - countOf(a, kind));
  return found;
}
