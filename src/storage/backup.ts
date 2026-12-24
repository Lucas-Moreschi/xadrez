import { deleteData, listData, restoreData, type Namespace } from './data';
import { getGame, listGames, saveGame, updateGame, type SavedGame } from './games';
import { merge } from './merge';
import { cleanProfile, DEFAULT_PROFILE, isNumber, isRecord, updateProfile } from './profile';

// Cópia de segurança num arquivo só, para guardar ou levar para outro aparelho sem precisar de conta.

const NAMESPACES: Namespace[] = ['analysis', 'lesson', 'review', 'puzzle', 'train', 'profile', 'bot', 'coach'];
/** o que "zerar progresso" apaga; partidas e análises ficam */
const PROGRESS: Namespace[] = ['lesson', 'review', 'puzzle', 'train', 'bot'];
/** o repertório que a pessoa montou é trabalho dela, não progresso */
const KEEP = 'myrep';

type Row = [Namespace, string, unknown];
export interface Backup {
  createdAt: number;
  data: Row[];
  games: SavedGame[];
  /** registros do arquivo que não dá para aproveitar */
  ignored: number;
}

export async function createBackup(): Promise<string> {
  const data: Row[] = [];
  for (const ns of NAMESPACES) for (const [key, value] of await listData(ns)) data.push([ns, key, value]);
  return JSON.stringify({ app: 'xadrez', version: 1, createdAt: Date.now(), data, games: await listGames() });
}

/** Baixa a cópia como um arquivo. */
export async function downloadBackup(): Promise<void> {
  const url = URL.createObjectURL(new Blob([await createBackup()], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `xadrez-${new Date().toISOString().slice(0, 10)}.json`;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const isKey = (value: unknown): value is string => typeof value === 'string' && value.length > 0 && value.length <= 150;

/** Um registro do arquivo, conferido pelo que cada gaveta guarda; null se não servir. */
function cleanRow(row: unknown): Row | null {
  if (!Array.isArray(row) || row.length !== 3 || !isKey(row[1])) return null;
  const [ns, key, value] = row as Row;
  switch (ns) {
    case 'profile':
      return key === 'me' && isRecord(value) ? [ns, key, cleanProfile(value)] : null;
    case 'coach':
      return typeof value === 'string' ? [ns, key, value] : null;
    case 'analysis':
      return isRecord(value) && Array.isArray(value.positions) && value.positions.every(isRecord) && isNumber(value.depth) ? [ns, key, value] : null;
    case 'train':
      return isRecord(value) || isNumber(value) ? [ns, key, value] : null;
    case 'lesson':
    case 'review':
    case 'puzzle':
    case 'bot':
      return isRecord(value) ? [ns, key, value] : null;
    default:
      return null;
  }
}

const RESULTS = ['1-0', '0-1', '1/2-1/2', '*'];
const SOURCES = ['bot', 'import', 'chesscom', 'lichess', 'friend'];
const TEXTS = ['date', 'event', 'timeControl', 'reason', 'botId', 'url'] as const;
const NUMBERS = ['level', 'botRating', 'whiteElo', 'blackElo'] as const;

function cleanGame(raw: unknown): SavedGame | null {
  if (!isRecord(raw) || !isKey(raw.id) || typeof raw.pgn !== 'string' || !isNumber(raw.createdAt)) return null;
  const game: Record<string, unknown> = {
    ...raw,
    white: typeof raw.white === 'string' ? raw.white : '?',
    black: typeof raw.black === 'string' ? raw.black : '?',
    result: RESULTS.includes(raw.result as string) ? raw.result : '*',
    source: SOURCES.includes(raw.source as string) ? raw.source : 'import',
    plies: isNumber(raw.plies) ? raw.plies : 0,
  };
  for (const key of TEXTS) if (typeof game[key] !== 'string') delete game[key];
  for (const key of NUMBERS) if (!isNumber(game[key])) delete game[key];
  if (game.userColor !== 'w' && game.userColor !== 'b') delete game.userColor;
  if (!/^https:\/\//i.test(String(game.url ?? ''))) delete game.url;
  if (!isRecord(game.accuracy)) delete game.accuracy;
  if (!isRecord(game.digest) || typeof game.digest.fen !== 'string') delete game.digest;
  return game as unknown as SavedGame;
}

/** Lê e confere o arquivo, sem gravar nada. Lança 'invalid' se não for uma cópia deste app. */
export function parseBackup(text: string): Backup {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error('invalid');
  }
  if (!isRecord(parsed) || parsed.app !== 'xadrez' || parsed.version !== 1 || !Array.isArray(parsed.data) || !Array.isArray(parsed.games)) throw new Error('invalid');
  const data = parsed.data.map(cleanRow).filter((row) => row !== null);
  const games = parsed.games.map(cleanGame).filter((game) => game !== null);
  const total = parsed.data.length + parsed.games.length;
  if (total > 0 && data.length + games.length === 0) throw new Error('invalid');
  return { createdAt: isNumber(parsed.createdAt) ? parsed.createdAt : 0, data, games, ignored: total - data.length - games.length };
}

/** Junta a cópia ao que existe aqui: nada é apagado e o progresso mais adiantado fica. */
export async function restoreBackup({ createdAt, data, games }: Backup): Promise<void> {
  for (const game of games) {
    // A pessoa pediu a cópia de volta: partida apagada depois dela também volta.
    if (await getGame(game.id)) await updateGame(game.id, (here) => merge(`game:${game.id}`, undefined, here, game, 'local') as SavedGame);
    else await saveGame(game);
  }
  await Promise.all(data.map(([ns, key, value]) => restoreData(`${ns}:${key}`, value, createdAt)));
}

/** Apaga lições, problemas, treinos e ratings. Ficam as partidas, as análises, o repertório e as escolhas do perfil. */
export async function resetProgress(): Promise<void> {
  for (const ns of PROGRESS) {
    const keys = (await listData(ns)).map(([key]) => key).filter((key) => ns !== 'train' || key !== KEEP);
    await Promise.all(keys.map((key) => deleteData(ns, key)));
  }
  const { puzzle, bots, streak, achievements } = DEFAULT_PROFILE;
  await updateProfile({ puzzle, bots, streak, achievements, untimed: undefined, placedLevel: DEFAULT_PROFILE.placedLevel, onboarded: DEFAULT_PROFILE.onboarded });
}
