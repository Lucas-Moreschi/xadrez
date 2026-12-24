import { beforeEach, expect, it, vi } from 'vitest';
import { installFakeDb, type FakeDb } from './fakeIndexedDb';
import type { SavedGame } from './games';

const game: SavedGame = { id: 'g1', createdAt: 1, source: 'import', white: 'Ana', black: 'Beto', result: '1-0', pgn: '1. e4 *', plies: 1 };
let db: FakeDb;
const load = async () => {
  vi.resetModules();
  return { ...(await import('./games')), ...(await import('./data')) };
};
beforeEach(() => {
  db = installFakeDb();
});

it('duas mudanças na mesma partida ficam as duas', async () => {
  const { saveGame, updateGame, getGame } = await load();
  await saveGame(game);
  await Promise.all([
    updateGame('g1', (now) => ({ ...now, userColor: 'w' })),
    updateGame('g1', (now) => ({ ...now, accuracy: { w: 90, b: 70 } })),
  ]);
  expect(await getGame('g1')).toMatchObject({ userColor: 'w', accuracy: { w: 90, b: 70 } });
});

it('mudar uma partida apagada não a traz de volta', async () => {
  const { saveGame, deleteGame, updateGame, listGames, wasDeleted } = await load();
  await saveGame(game);
  await deleteGame('g1');
  expect(await updateGame('g1', (now) => ({ ...now, userColor: 'w' }))).toBeUndefined();
  expect(await listGames()).toEqual([]);
  expect(await wasDeleted('g1')).toBe(true);
});

it('contagens ao mesmo tempo no mesmo registro não se perdem', async () => {
  const { updateData, getData } = await load();
  await Promise.all([1, 2, 3].map(() => updateData<{ n: number }>('train', 'day:x', { n: 0 }, (day) => ({ n: day.n + 1 }))));
  expect(await getData('train', 'day:x')).toEqual({ n: 3 });
});

it('sem espaço: a gravação falha, avisa e não deixa nada pela metade', async () => {
  const { putData, getData } = await load();
  await putData('train', 'calc', 1);
  db.failWrites = Object.assign(new Error('cheio'), { name: 'QuotaExceededError' });
  await expect(putData('train', 'calc', 2)).rejects.toThrow('cheio');
  db.failWrites = null;
  expect(await getData('train', 'calc')).toBe(1);
});
