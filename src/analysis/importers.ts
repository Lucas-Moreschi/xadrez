import type { Side } from '../chess/clock';
import { parsePgn } from '../chess/pgn';
import { getGame, saveGame, type SavedGame } from '../storage/games';

export type Site = 'chesscom' | 'lichess';

export class ImportError extends Error {
  constructor(public readonly kind: 'notFound' | 'network' | 'empty') {
    super(kind);
  }
}

interface RemoteGame {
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
      out.push({
        id: `chesscom-${game.url.split('/').pop()}`,
        pgn: game.pgn,
        endedAt: game.end_time * 1000,
        url: game.url,
        timeClass: (['bullet', 'blitz', 'rapid', 'daily'] as const).find((c) => c === game.time_class),
      });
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
    const speed = game.speed === 'ultraBullet' ? 'bullet' : game.speed === 'correspondence' ? 'daily' : game.speed;
    out.push({
      id: `lichess-${game.id}`,
      pgn: game.pgn,
      endedAt: game.lastMoveAt ?? game.createdAt,
      url: `https://lichess.org/${game.id}`,
      timeClass: (['bullet', 'blitz', 'rapid', 'classical', 'daily'] as const).find((c) => c === speed),
    });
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
  failed: number;
}

/** Busca as partidas do usuário num site e guarda as que ainda não estavam na biblioteca. */
export async function importFromSite(site: Site, username: string, max: number, signal?: AbortSignal): Promise<ImportSummary> {
  const remote = site === 'chesscom' ? await fetchChessCom(username, max, signal) : await fetchLichess(username, max, signal);
  if (remote.length === 0) throw new ImportError('empty');
  const summary: ImportSummary = { added: [], existing: 0, failed: 0 };
  for (const item of remote) {
    if (await getGame(item.id)) {
      summary.existing++;
      continue;
    }
    const game = toSavedGame(item, site, username);
    if (!game) {
      summary.failed++;
      continue;
    }
    await saveGame(game);
    summary.added.push(game.id);
  }
  return summary;
}
