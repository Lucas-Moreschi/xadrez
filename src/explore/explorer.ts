import { Chess } from 'chess.js';
import { chesscomToLichess, lichessToChesscom } from '../bots/brain';
import type { Side } from '../chess/clock';
import { listGames, type SavedGame } from '../storage/games';

// Explorador de aberturas: o que se joga em cada posição, em três fontes.
// - mestres: API pública do explorador do Lichess; só a posição é enviada
// - jogadores do seu nível: contagem de lances de partidas reais de blitz que já vem com o app (public/bots)
// - suas partidas: a biblioteca deste aparelho

/** Um lance e o que aconteceu depois dele. Sem resultados quando a fonte só tem a contagem. */
export interface MoveStat {
  san: string;
  games: number;
  results?: { white: number; draws: number; black: number };
}

/** A posição sem os contadores de lances: transposições caem no mesmo lugar. */
export const positionKey = (fen: string): string => fen.split(' ').slice(0, 4).join(' ');

// ---------- mestres ----------

export type ExplorerProblem = 'offline' | 'login' | 'busy';
export class ExplorerError extends Error {
  constructor(public readonly kind: ExplorerProblem) {
    super(kind);
  }
}

const mastersCache = new Map<string, MoveStat[]>();

export async function fetchMasters(fen: string, signal?: AbortSignal): Promise<MoveStat[]> {
  const key = positionKey(fen);
  const cached = mastersCache.get(key);
  if (cached) return cached;
  let response: Response;
  try {
    response = await fetch(`https://explorer.lichess.org/masters?fen=${encodeURIComponent(`${key} 0 1`)}&moves=8&topGames=0`, { signal });
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new ExplorerError('offline');
  }
  // A documentação do Lichess já marca o explorador como restrito a quem tem login; se fecharem de vez, a tela explica.
  if (response.status === 401 || response.status === 403) throw new ExplorerError('login');
  if (!response.ok) throw new ExplorerError(response.status === 429 ? 'busy' : 'offline');
  const data = (await response.json()) as { moves?: Array<{ san: string; white: number; draws: number; black: number }> };
  const stats = (data.moves ?? []).map(({ san, white, draws, black }) => ({ san, games: white + draws + black, results: { white, draws, black } }));
  mastersCache.set(key, stats);
  return stats;
}

// ---------- jogadores do nível ----------

export const BOOK_BANDS = [600, 800, 1000, 1200, 1400, 1600, 1800, 2000, 2200, 2400] as const;
/** os livros vão até este número de lances individuais */
export const BOOK_PLIES = 12;

/** A faixa (blitz do Lichess, de 200 em 200) em que cai um rating de blitz do Chess.com. */
export function bandFor(chesscom: number): number {
  const lichess = chesscomToLichess(chesscom);
  return BOOK_BANDS.reduce<number>((best, band) => (lichess >= band ? band : best), BOOK_BANDS[0]);
}

/** O rating do Chess.com no meio da faixa, arredondado: é aproximado, porque a conversão entre os sites também é. */
export const bandLabel = (band: number): number => Math.round(lichessToChesscom(band + 100) / 50) * 50;

type Book = Record<string, Record<string, number>>;
const books = new Map<number, Promise<Book>>();

export function loadBook(band: number): Promise<Book> {
  let promise = books.get(band);
  if (!promise) {
    promise = fetch(new URL(`bots/book-${band}.json`, document.baseURI)).then((response) => {
      if (!response.ok) throw new ExplorerError('offline');
      return response.json() as Promise<Book>;
    });
    promise.catch(() => books.delete(band));
    books.set(band, promise);
  }
  return promise;
}

export const bookStats = (book: Book, moves: readonly string[]): MoveStat[] =>
  Object.entries(book[moves.join(' ')] ?? {})
    .map(([san, games]) => ({ san, games }))
    .sort((a, b) => b.games - a.games);

// ---------- suas partidas ----------

const OWN_PLIES = 40;

/** Os lances de um PGN, sem cabeçalhos, comentários, variantes, números nem resultado. */
export function sanList(pgn: string, limit = OWN_PLIES): string[] {
  let text = pgn.replace(/^\s*\[[^\n]*\]\s*$/gm, ' ').replace(/\{[^}]*\}/g, ' ').replace(/;[^\n]*/g, ' ');
  for (let before = ''; before !== text; ) {
    before = text;
    text = text.replace(/\([^()]*\)/g, ' ');
  }
  return text
    .replace(/\d+\.+/g, ' ')
    .split(/\s+/)
    .filter((token) => token && !/^(\$\d+|1-0|0-1|1\/2-1\/2|\*)$/.test(token))
    .slice(0, limit);
}

interface Node {
  fen: string;
  children: Map<string, { san: string; node: Node }>;
}

/** Por lado do jogador: posição -> lance -> resultados. */
export type OwnIndex = Record<Side, Map<string, Map<string, MoveStat>>>;

const pause = () => new Promise((resolve) => setTimeout(resolve, 0));

/** Percorre as partidas e soma os resultados por posição. As aberturas repetidas só são calculadas uma vez. */
export async function buildOwnIndex(games: readonly SavedGame[]): Promise<OwnIndex> {
  const index: OwnIndex = { w: new Map(), b: new Map() };
  const root: Node = { fen: new Chess().fen(), children: new Map() };
  let done = 0;
  for (const game of games) {
    if (!game.userColor || game.result === '*' || /^\[FEN "/m.test(game.pgn)) continue;
    if (++done % 25 === 0) await pause(); // não trava a tela com uma biblioteca grande
    const positions = index[game.userColor];
    const result = game.result === '1-0' ? 'white' : game.result === '0-1' ? 'black' : 'draws';
    const seen = new Set<string>(); // posição repetida na mesma partida conta uma vez
    let node = root;
    for (const raw of sanList(game.pgn)) {
      let next = node.children.get(raw);
      if (!next) {
        const chess = new Chess(node.fen);
        try {
          next = { san: chess.move(raw).san, node: { fen: chess.fen(), children: new Map() } };
        } catch {
          break;
        }
        node.children.set(raw, next);
      }
      const key = positionKey(node.fen);
      if (!seen.has(key)) {
        seen.add(key);
        let moves = positions.get(key);
        if (!moves) positions.set(key, (moves = new Map()));
        const stat = moves.get(next.san) ?? { san: next.san, games: 0, results: { white: 0, draws: 0, black: 0 } };
        stat.games += 1;
        stat.results![result] += 1;
        moves.set(next.san, stat);
      }
      node = next.node;
    }
  }
  return index;
}

export const loadOwnIndex = async (): Promise<OwnIndex> => buildOwnIndex(await listGames());

export const ownStats = (index: OwnIndex, side: Side, fen: string): MoveStat[] =>
  [...(index[side].get(positionKey(fen))?.values() ?? [])].sort((a, b) => b.games - a.games);
