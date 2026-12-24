import { clear, createStore, del, get, promisifyRequest, values } from 'idb-keyval';
import type { MoveClass } from '../analysis/review';
import type { Side } from '../chess/clock';
import type { EndReason } from '../chess/game';
import type { Text } from '../i18n';
import { getChange, markGame, settleGame, type Remote } from './data';
import { merge, same } from './merge';
import { watched } from './space';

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
  /** valeu rating: da posição inicial, sem ajuda e sem voltar lance. Falta nas partidas antigas */
  rated?: boolean;
  // Partidas vindas de outros sites:
  whiteElo?: number;
  blackElo?: number;
  timeClass?: 'bullet' | 'blitz' | 'rapid' | 'classical' | 'daily';
  url?: string;
  /** resumo da análise, para a lista não precisar abrir a análise inteira */
  accuracy?: { w: number | null; b: number | null };
  digest?: GameDigest;
}

const store = createStore('xadrez', 'partidas');

const read = (s: IDBObjectStore, id: string) => promisifyRequest(s.get(id) as IDBRequest<SavedGame | undefined>);

/** Lê, decide e grava uma partida na mesma transação. `change` devolve a própria partida (ou nada) para não gravar. */
const edit = (id: string, change: (game: SavedGame | undefined) => SavedGame | undefined): Promise<{ game: SavedGame | undefined; changed: boolean }> =>
  watched(
    store('readwrite', async (s) => {
      const done = promisifyRequest(s.transaction);
      done.catch(() => undefined);
      const old = await read(s, id);
      const game = change(old);
      const changed = game !== undefined && game !== old;
      if (changed) s.put(game, id);
      await done;
      return { game, changed };
    }),
  );

/** Guarda uma partida nova (ou troca a que tem o mesmo id). Para mudar uma que já existe, use updateGame. */
export async function saveGame(game: SavedGame): Promise<void> {
  await edit(game.id, () => game);
  await markGame(game.id);
}

/** Muda uma partida que já existe. Devolve undefined, sem criar nada, se ela foi apagada enquanto isso. */
export async function updateGame(id: string, change: (game: SavedGame) => SavedGame): Promise<SavedGame | undefined> {
  const { game, changed } = await edit(id, (old) => old && change(old));
  if (changed) await markGame(id);
  return game;
}

export const getGame = (id: string) => get<SavedGame>(id, store);

/** Apaga a partida e a análise dela. */
export async function deleteGame(id: string): Promise<void> {
  await watched(del(id, store));
  await markGame(id, true);
}

/** A pessoa apagou esta partida? Assim ela não volta sozinha na próxima busca. */
export const wasDeleted = async (id: string): Promise<boolean> => (await getChange(`game:${id}`))?.del === true;

/** Recebe uma partida da conta. Apagar vale mais que qualquer anotação feita aqui ao mesmo tempo. */
export async function receiveGame(id: string, remote: Remote): Promise<boolean> {
  const change = await getChange(`game:${id}`);
  const pending = change !== undefined && !change.ok;
  if (remote.del) {
    const had = (await getGame(id)) !== undefined;
    await del(id, store);
    await settleGame(id, { t: remote.t, del: true, ok: true }, change?.t);
    return had;
  }
  if (pending && change.del) return false;
  const { game, changed } = await edit(id, (local) => {
    const next = pending && local ? (merge(`game:${id}`, undefined, local, remote.v, change.t > remote.t ? 'local' : 'remote') as SavedGame) : (remote.v as SavedGame);
    return local && same(local, next) ? local : next;
  });
  const equal = same(game, remote.v);
  await settleGame(id, equal ? { t: remote.t, ok: true } : { t: Math.max(change?.t ?? 0, remote.t) + 1 }, change?.t);
  return changed;
}

/** Esvazia a lista só neste aparelho. */
export const wipeGames = () => clear(store);

export async function listGames(): Promise<SavedGame[]> {
  const games = await values<SavedGame>(store);
  return games.sort((a, b) => b.createdAt - a.createdAt);
}
