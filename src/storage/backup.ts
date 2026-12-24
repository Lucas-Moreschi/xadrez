import { deleteData, listData, putData, type Namespace } from './data';
import { listGames, saveGame, type SavedGame } from './games';
import { DEFAULT_PROFILE, loadProfile, updateProfile } from './profile';

// Cópia de segurança num arquivo só, para guardar ou levar para outro aparelho sem precisar de conta.

const NAMESPACES: Namespace[] = ['analysis', 'lesson', 'review', 'puzzle', 'train', 'profile', 'bot', 'coach'];
/** o que "zerar progresso" apaga; partidas e análises ficam */
const PROGRESS: Namespace[] = ['lesson', 'review', 'puzzle', 'train', 'bot'];

interface Backup {
  app: 'xadrez';
  version: 1;
  createdAt: number;
  data: Array<[Namespace, string, unknown]>;
  games: SavedGame[];
}

export async function createBackup(): Promise<string> {
  const data: Backup['data'] = [];
  for (const ns of NAMESPACES) for (const [key, value] of await listData(ns)) data.push([ns, key, value]);
  const backup: Backup = { app: 'xadrez', version: 1, createdAt: Date.now(), data, games: await listGames() };
  return JSON.stringify(backup);
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

/** Confere o arquivo inteiro antes de gravar qualquer coisa. Lança 'invalid' se não for uma cópia deste app. */
export function parseBackup(text: string): Backup {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error('invalid');
  }
  if (!isRecord(parsed) || parsed.app !== 'xadrez' || parsed.version !== 1 || !Array.isArray(parsed.data) || !Array.isArray(parsed.games)) throw new Error('invalid');
  const dataOk = parsed.data.every(
    (row) => Array.isArray(row) && row.length === 3 && NAMESPACES.includes(row[0] as Namespace) && typeof row[1] === 'string' && row[2] !== null && row[2] !== undefined,
  );
  const gamesOk = parsed.games.every((game) => isRecord(game) && typeof game.id === 'string' && typeof game.pgn === 'string' && typeof game.createdAt === 'number');
  if (!dataOk || !gamesOk) throw new Error('invalid');
  return parsed as unknown as Backup;
}

/** Traz a cópia para este aparelho. Registros iguais são substituídos; o resto do que já existe aqui fica. */
export async function restoreBackup(text: string): Promise<{ games: number }> {
  const backup = parseBackup(text);
  for (const game of backup.games) await saveGame(game);
  await Promise.all(backup.data.map(([ns, key, value]) => putData(ns, key, value)));
  return { games: backup.games.length };
}

/** Apaga lições, problemas, treinos e ratings. Ficam as partidas, as análises e as escolhas do perfil. */
export async function resetProgress(): Promise<void> {
  for (const ns of PROGRESS) await Promise.all((await listData(ns)).map(([key]) => deleteData(ns, key)));
  const { name, avatar, chesscom, lichess, siteRatings, goal, minutesPerDay } = await loadProfile();
  await updateProfile({ ...DEFAULT_PROFILE, name, avatar, chesscom, lichess, siteRatings, goal, minutesPerDay });
}
