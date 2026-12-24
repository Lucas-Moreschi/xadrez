import type { Side } from '../chess/clock';
import { parsePgn } from '../chess/pgn';
import { getGame, saveGame, type SavedGame } from '../storage/games';

export type Site = 'chesscom' | 'lichess';

export class ImportError extends Error {
  constructor(public readonly kind: 'notFound' | 'network' | 'empty' | 'gameNotFound' | 'unsupported') {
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

async function fetchJson<T>(url: string, signal?: AbortSignal, headers?: Record<string, string>): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url, { signal, headers });
  } catch {
    throw new ImportError('network');
  }
  if (response.status === 404) throw new ImportError('notFound');
  if (!response.ok) throw new ImportError('network');
  return (await response.json()) as T;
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

/** Últimas partidas públicas de um usuário do Chess.com, da mais nova para a mais antiga. */
export async function fetchChessCom(username: string, max: number, signal?: AbortSignal): Promise<RemoteGame[]> {
  const user = encodeURIComponent(username.trim().toLowerCase());
  const { archives } = await fetchJson<{ archives: string[] }>(
    `https://api.chess.com/pub/player/${user}/games/archives`,
    signal,
  );
  const out: RemoteGame[] = [];
  // Os arquivos são mensais; começa pelo mês mais recente e para quando tiver partidas suficientes.
  for (const url of [...archives].reverse()) {
    const { games } = await fetchJson<ChessComArchive>(url, signal);
    for (const game of [...games].reverse()) {
      if (game.rules !== 'chess' || !game.pgn) continue;
      out.push(fromChessCom(game));
      if (out.length >= max) return out;
    }
  }
  return out;
}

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

/** Últimas partidas públicas de um usuário do Lichess. */
export async function fetchLichess(username: string, max: number, signal?: AbortSignal): Promise<RemoteGame[]> {
  const user = encodeURIComponent(username.trim());
  let response: Response;
  try {
    response = await fetch(
      `https://lichess.org/api/games/user/${user}?max=${max}&pgnInJson=true&clocks=true&perfType=ultraBullet,bullet,blitz,rapid,classical,correspondence`,
      { signal, headers: { Accept: 'application/x-ndjson' } },
    );
  } catch {
    throw new ImportError('network');
  }
  if (response.status === 404) throw new ImportError('notFound');
  if (!response.ok) throw new ImportError('network');
  const text = await response.text();
  const out: RemoteGame[] = [];
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    const game = JSON.parse(line) as LichessGame;
    if (game.variant !== 'standard' || !game.pgn) continue;
    out.push(fromLichess(game));
  }
  return out;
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
}

/** Guarda na biblioteca as partidas que ainda não estavam lá. */
export async function keepGames(games: readonly SavedGame[]): Promise<ImportSummary> {
  const summary: ImportSummary = { added: [], existing: 0 };
  for (const game of games) {
    if (await getGame(game.id)) {
      summary.existing++;
      continue;
    }
    await saveGame(game);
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
  const user = encodeURIComponent(username.trim().toLowerCase());
  const { archives } = await fetchJson<{ archives: string[] }>(`https://api.chess.com/pub/player/${user}/games/archives`, signal);
  const wanted = Number(link.id);
  const months = [...archives];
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
