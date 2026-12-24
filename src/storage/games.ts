import { clear, createStore, del, get, set, values } from 'idb-keyval';
import type { MoveClass } from '../analysis/review';
import type { Side } from '../chess/clock';
import type { EndReason } from '../chess/game';
import type { Text } from '../i18n';
import { deleteData, putData } from './data';

export type GameSource = 'bot' | 'import' | 'chesscom' | 'lichess' | 'friend';

/** O que o cartão da partida mostra sem abrir a análise. */
export interface GameDigest {
  /** posição final */
  fen: string;
  opening?: Text;
  /** lances de cada tipo, por lado; só em partida analisada */
  counts?: Record<Side, Record<MoveClass, number>>;
  /** versão das regras que fizeram a contagem (REVIEW_RULES) */
  rules?: number;
}

/** Uma partida guardada na biblioteca. Fica no banco local do navegador (IndexedDB). */
export interface SavedGame {
  id: string;
  createdAt: number;
  source: GameSource;
  white: string;
  black: string;
  /** "1-0", "0-1", "1/2-1/2" ou "*" */
  result: string;
  pgn: string;
  /** número de lances individuais (meio-lances) */
  plies: number;
  date?: string;
  event?: string;
  /** de que lado o dono do app jogou, quando dá para saber */
  userColor?: Side;
  timeControl?: string;
  reason?: EndReason;
  // Partidas contra bot:
  /** nível antigo, de partidas de antes dos bots com rating */
  level?: number;
  botId?: string;
  /** rating do bot no ritmo jogado, na hora da partida */
  botRating?: number;
  // Partidas vindas de outros sites:
  whiteElo?: number;
  blackElo?: number;
  timeClass?: 'bullet' | 'blitz' | 'rapid' | 'classical' | 'daily';
  url?: string;
  /** resumo da análise, para a lista não precisar abrir a análise inteira */
  accuracy?: { w: number; b: number };
  digest?: GameDigest;
}

const store = createStore('xadrez', 'partidas');

export async function saveGame(game: SavedGame, stamp?: number): Promise<void> {
  await set(game.id, game, store);
  await putData('game', game.id, null, stamp);
}

export const getGame = (id: string) => get<SavedGame>(id, store);

export async function deleteGame(id: string, stamp?: number): Promise<void> {
  await del(id, store);
  await deleteData('analysis', id, stamp);
  await deleteData('game', id, stamp);
}

/** Esvazia a lista só neste aparelho. */
export const wipeGames = () => clear(store);

export async function listGames(): Promise<SavedGame[]> {
  const games = await values<SavedGame>(store);
  return games.sort((a, b) => b.createdAt - a.createdAt);
}
