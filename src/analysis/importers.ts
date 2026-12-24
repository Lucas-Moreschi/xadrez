import type { Side } from '../chess/clock';
import { parsePgn } from '../chess/pgn';
import { listGames, saveGame, updateGame, wasDeleted, type SavedGame } from '../storage/games';

export type Site = 'chesscom' | 'lichess';

export class ImportError extends Error {
  constructor(public readonly kind: 'notFound' | 'gone' | 'busy' | 'network' | 'empty' | 'gameNotFound' | 'unsupported') {
    super(kind);
  }
}

export interface RemoteGame {
  id: string;
  pgn: string;
  endedAt: number;
  url?: string;
  timeClass?: SavedGame['timeClass'];
}

async function ask(url: string, signal?: AbortSignal, headers?: Record<string, string>): Promise<Response> {
  let response: Response;
  try {
    response = await fetch(url, { signal, headers });
  } catch {
    throw new ImportError('network');
  }
  if (response.ok) return response;
  throw new ImportError(({ 404: 'notFound', 410: 'gone', 429: 'busy' } as const)[response.status] ?? 'network');
}
const fetchJson = async <T>(url: string, signal?: AbortSignal, headers?: Record<string, string>) => (await (await ask(url, signal, headers)).json()) as T;

/** Um trecho da lista de partidas de alguém, e se ainda há mais além dele. */
export interface Found {
  games: RemoteGame[];
  more: boolean;
}

interface ChessComArchive {
  games: Array<{
    url: string;
    pgn?: string;
    end_time: number;
    time_class: string;
    rules: string;
  }>;
}

const fromChessCom = (game: ChessComArchive['games'][number]): RemoteGame => ({
  id: `chesscom-${game.url.split('/').pop()}`,
  pgn: game.pgn ?? '',
  endedAt: game.end_time * 1000,
  url: game.url,
  timeClass: (['bullet', 'blitz', 'rapid', 'daily'] as const).find((c) => c === game.time_class),
});

const chessComMonths = async (username: string, signal?: AbortSignal) =>
  (await fetchJson<{ archives: string[] }>(`https://api.chess.com/pub/player/${encodeURIComponent(username.trim().toLowerCase())}/games/archives`, signal)).archives;

/** Junta partidas dos meses, na ordem dada, até passar de `max`. */
async function fromMonths(months: readonly string[], max: number, wanted: (games: RemoteGame[]) => RemoteGame[], signal?: AbortSignal): Promise<Found> {
  const out: RemoteGame[] = [];
  for (const url of months) {
    const { games } = await fetchJson<ChessComArchive>(url, signal);
    out.push(...wanted(games.filter((game) => game.rules === 'chess' && game.pgn).map(fromChessCom)));
    if (out.length > max) return { games: out.slice(0, max), more: true };
  }
  return { games: out, more: false };
}

/** Últimas partidas públicas de um usuário do Chess.com, da mais nova para a mais antiga. */
export const fetchChessCom = async (username: string, max: number, signal?: AbortSignal): Promise<Found> =>
  fromMonths((await chessComMonths(username, signal)).reverse(), max, (games) => games.reverse(), signal);

interface LichessGame {
  id: string;
  variant: string;
  speed: string;
  createdAt: number;
  lastMoveAt?: number;
  pgn?: string;
}

function fromLichess(game: LichessGame): RemoteGame {
  const speed = game.speed === 'ultraBullet' ? 'bullet' : game.speed === 'correspondence' ? 'daily' : game.speed;
  return {
    id: `lichess-${game.id}`,
    pgn: game.pgn ?? '',
    endedAt: game.lastMoveAt ?? game.createdAt,
    url: `https://lichess.org/${game.id}`,
    timeClass: (['bullet', 'blitz', 'rapid', 'classical', 'daily'] as const).find((c) => c === speed),
  };
}

async function lichessGames(username: string, query: string, max: number, signal?: AbortSignal): Promise<Found> {
  const response = await ask(
    `https://lichess.org/api/games/user/${encodeURIComponent(username.trim())}?max=${max + 1}${query}&pgnInJson=true&clocks=true&perfType=ultraBullet,bullet,blitz,rapid,classical,correspondence`,
    signal,
    { Accept: 'application/x-ndjson' },
  );
  const lines = (await response.text()).split('\n').filter((line) => line.trim());
  const games = lines.slice(0, max).map((line) => JSON.parse(line) as LichessGame);
  return { games: games.filter((game) => game.variant === 'standard' && game.pgn).map(fromLichess), more: lines.length > max };
}

/** Últimas partidas públicas de um usuário do Lichess. */
export const fetchLichess = (username: string, max: number, signal?: AbortSignal): Promise<Found> => lichessGames(username, '', max, signal);

const DAY = 24 * 60 * 60 * 1000;

/** As partidas que terminaram depois de `since`, da mais antiga para a mais nova: parando no meio, dá para continuar dali. */
export async function fetchSince(site: Site, username: string, since: number, max: number, signal?: AbortSignal): Promise<Found> {
  const after = (games: RemoteGame[]) => games.filter((game) => game.endedAt > since).sort((a, b) => a.endedAt - b.endedAt);
  if (site === 'lichess') {
    // O Lichess procura pelo começo da partida; um dia de folga pega as que começaram antes e terminaram depois.
    const { games, more } = await lichessGames(username, `&since=${since - DAY}&sort=dateAsc`, max, signal);
    return { games: after(games), more };
  }
  const first = new Date(since - DAY).toISOString().slice(0, 7).replace('-', '/');
  const months = (await chessComMonths(username, signal)).filter((url) => url.slice(-7) >= first);
  return fromMonths(months, max, after, signal);
}

/** Transforma o PGN vindo do site numa partida da biblioteca. Devolve null se o PGN não puder ser lido. */
export function toSavedGame(remote: RemoteGame, site: Site, username: string): SavedGame | null {
  try {
    const parsed = parsePgn(remote.pgn);
    if (parsed.moves.length === 0) return null;
    const header = (key: string) => {
      const value = parsed.headers[key];
      return value && value !== '?' ? value : undefined;
    };
    const white = header('White') ?? '?';
    const black = header('Black') ?? '?';
    const me = username.trim().toLowerCase();
    const userColor: Side | undefined = white.toLowerCase() === me ? 'w' : black.toLowerCase() === me ? 'b' : undefined;
    const elo = (key: string) => {
      const n = Number(header(key));
      return Number.isFinite(n) && n > 0 ? n : undefined;
    };
    return {
      id: remote.id,
      createdAt: remote.endedAt,
      source: site,
      white,
      black,
      result: header('Result') ?? '*',
      pgn: remote.pgn,
      plies: parsed.moves.length,
      date: header('UTCDate') ?? header('Date'),
      event: header('Event'),
      userColor,
      timeControl: header('TimeControl'),
      whiteElo: elo('WhiteElo'),
      blackElo: elo('BlackElo'),
      timeClass: remote.timeClass,
      url: remote.url,
    };
  } catch {
    return null;
  }
}

export interface ImportSummary {
  added: string[];
  existing: number;
  /** como cada partida pedida se chama na biblioteca, na mesma ordem */
  ids: string[];
}

const movesOf = (pgn: string) => {
  const { headers, startFen, moves } = parsePgn(pgn);
  return { date: headers.Date, key: JSON.stringify([startFen, moves.map((move) => move.san)]) };
};

/** A mesma partida, já guardada: pelo número do site ou, se veio colada como PGN, por jogadores e lances. */
export function findSame(library: readonly SavedGame[], game: SavedGame): SavedGame | undefined {
  const same = library.find((other) => other.id === game.id || (game.url !== undefined && other.url === game.url));
  if (same) return same;
  const names = ({ white, black }: SavedGame) => `${white}\n${black}`.toLowerCase();
  // Ler um PGN custa caro: só confere os lances de quem já bate no resto.
  const twins = library.filter((other) => other.source === 'import' && !other.url && other.plies === game.plies && other.result === game.result && names(other) === names(game));
  if (twins.length === 0) return undefined;
  const mine = movesOf(game.pgn);
  return twins.find((other) => {
    try {
      const { date, key } = movesOf(other.pgn);
      return key === mine.key && (!date || !mine.date || date.includes('?') || date === mine.date);
    } catch {
      return false;
    }
  });
}

/** Guarda na biblioteca as partidas que ainda não estavam lá. `auto`: ninguém pediu, então as apagadas não voltam. */
export async function keepGames(games: readonly SavedGame[], auto = false): Promise<ImportSummary> {
  const summary: ImportSummary = { added: [], existing: 0, ids: [] };
  const library = await listGames();
  for (const game of games) {
    const same = findSame(library, game);
    summary.ids.push(same?.id ?? game.id);
    if (same) {
      summary.existing++;
      if (same.source === 'import' && game.url && !same.url) {
        // Veio antes como PGN: ganha o que o site sabe dela e continua com a análise.
        const { source, url, timeClass, createdAt, userColor, whiteElo, blackElo } = game;
        const next = await updateGame(same.id, (old) => ({ ...old, source, url, createdAt, timeClass: old.timeClass ?? timeClass, userColor: old.userColor ?? userColor, whiteElo: old.whiteElo ?? whiteElo, blackElo: old.blackElo ?? blackElo }));
        if (next) library[library.indexOf(same)] = next;
      }
      continue;
    }
    if (auto && (await wasDeleted(game.id))) continue;
    await saveGame(game);
    library.push(game);
    summary.added.push(game.id);
  }
  return summary;
}

// ---------- Uma partida pelo link ----------

export interface GameLink {
  site: Site;
  id: string;
  /** partida por correspondência: a numeração segue outra ordem */
  daily: boolean;
}

/** Endereços do Lichess com oito letras que não são partidas. */
const LICHESS_PAGES = new Set(['training', 'practice', 'analysis', 'features', 'streamer', 'timeline']);

/** Reconhece o endereço de uma partida do Chess.com ou do Lichess, em qualquer das formas que os sites usam. */
export function parseGameLink(text: string): GameLink | null {
  let url: URL;
  try {
    const trimmed = text.trim();
    url = new URL(/^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`);
  } catch {
    return null;
  }
  const host = url.hostname.toLowerCase();
  if (host === 'chess.com' || host.endsWith('.chess.com')) {
    const id = /\/(?:game|live|daily)(?:\/[a-z]+)*\/(\d{4,})/.exec(url.pathname)?.[1];
    return id ? { site: 'chesscom', id, daily: url.pathname.includes('/daily') } : null;
  }
  if (host === 'lichess.org') {
    // O endereço de quem jogou tem 4 letras a mais, que identificam o jogador e ficam de fora.
    const id = /^\/(?:embed\/(?:game\/)?)?([A-Za-z0-9]{8})(?:[A-Za-z0-9]{4})?(?:\/|$)/.exec(url.pathname)?.[1];
    return id && !LICHESS_PAGES.has(id) ? { site: 'lichess', id, daily: false } : null;
  }
  return null;
}

const chessComId = (game: { url: string }) => Number(game.url.split('/').pop());

/**
 * O Chess.com não entrega partida pelo número, só o mês inteiro de um jogador. Como os números crescem com o tempo,
 * dá para achar o mês certo abrindo poucos deles: olha o do meio e vai para a metade mais antiga ou mais nova.
 */
async function findChessCom(link: GameLink, username: string, signal?: AbortSignal): Promise<RemoteGame> {
  const wanted = Number(link.id);
  const months = await chessComMonths(username, signal);
  let [low, high] = [0, months.length - 1];
  while (low <= high) {
    // Nas partidas por correspondência o número segue o começo da partida, e o mês é o do fim: vai do mais novo para trás.
    const middle = link.daily ? high : Math.floor((low + high) / 2);
    const { games } = await fetchJson<ChessComArchive>(months[middle], signal);
    const game = games.find((item) => chessComId(item) === wanted && item.url.includes('/daily/') === link.daily);
    if (game) {
      if (game.rules !== 'chess' || !game.pgn) throw new ImportError('unsupported');
      return fromChessCom(game);
    }
    const ids = games.filter((item) => !item.url.includes('/daily/')).map(chessComId);
    if (link.daily) high = middle - 1;
    else if (ids.length === 0) {
      months.splice(middle, 1);
      high -= 1;
    } else if (wanted < Math.min(...ids)) high = middle - 1;
    else if (wanted > Math.max(...ids)) low = middle + 1;
    else break;
  }
  throw new ImportError('gameNotFound');
}

/** Busca uma partida pelo link. No Chess.com é preciso o nome de um dos jogadores. */
export async function fetchByLink(link: GameLink, username: string, signal?: AbortSignal): Promise<RemoteGame> {
  if (link.site === 'chesscom') return findChessCom(link, username, signal);
  try {
    const game = await fetchJson<LichessGame>(`https://lichess.org/game/export/${link.id}?pgnInJson=true&clocks=true`, signal, { Accept: 'application/json' });
    if (game.variant !== 'standard' || !game.pgn) throw new ImportError('unsupported');
    return fromLichess(game);
  } catch (error) {
    throw error instanceof ImportError && error.kind === 'notFound' ? new ImportError('gameNotFound') : error;
  }
}
