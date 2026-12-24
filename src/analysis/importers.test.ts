import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { installFakeDb, installFakeStorage } from '../storage/fakeIndexedDb';

const DAY = 86_400_000;
const START = Date.UTC(2026, 9, 20);
const MOVES = ['e4 e5', 'd4 d5', 'c4 c5', 'Nf3 Nf6', 'f4 f5', 'b3 b6', 'g3 g6'];

/** Um Chess.com de mentira: uma partida a cada meio dia. */
const remote = (n: number) => {
  const at = START + n * (DAY / 2);
  const date = new Date(at).toISOString().slice(0, 10).replaceAll('-', '.');
  const pgn = `[White "Ana"]\n[Black "Rui"]\n[Date "${date}"]\n[Result "1-0"]\n\n1. ${MOVES[n % 7]} 1-0`;
  return { url: `https://www.chess.com/game/live/${1000 + n}`, pgn, end_time: at / 1000, rules: 'chess', time_class: 'blitz' };
};
const monthOf = (seconds: number) => new Date(seconds * 1000).toISOString().slice(0, 7).replace('-', '/');

let count = 0;
let down = false;
let clock = 0;
beforeEach(() => {
  count = 0;
  down = false;
  clock = START + 100 * DAY;
  vi.spyOn(Date, 'now').mockImplementation(() => clock);
  vi.stubGlobal('navigator', { onLine: true });
  vi.stubGlobal('fetch', async (url: string) => {
    if (down) return new Response('', { status: 429 });
    const all = Array.from({ length: count }, (_, n) => remote(n));
    const base = 'https://api.chess.com/pub/player/ana/games/';
    const months = [...new Set(all.map((game) => monthOf(game.end_time)))];
    if (url.endsWith('/archives')) return Response.json({ archives: months.map((month) => base + month) });
    return Response.json({ games: all.filter((game) => base + monthOf(game.end_time) === url) });
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function modules() {
  installFakeDb();
  installFakeStorage();
  vi.resetModules();
  const [importers, auto, games, profile] = await Promise.all([import('./importers'), import('./autoImport'), import('../storage/games'), import('../storage/profile')]);
  await profile.updateProfile({ chesscom: 'Ana' });
  const first = importers.toSavedGame({ id: 'chesscom-1000', pgn: remote(0).pgn, endedAt: START, url: remote(0).url }, 'chesscom', 'ana')!;
  const ids = async () => (await games.listGames()).map((game) => game.id);
  return { importers, ...auto, games, first, ids };
}

it('traz todas as novas, mesmo muitas, continuando de onde parou', async () => {
  const m = await modules();
  await m.importers.keepGames([m.first]);
  count = 151; // 150 novas, em três meses
  await m.bringNewGames();
  expect(await m.ids()).toHaveLength(151);
  count = 451; // mais do que cabe numa vez
  clock += DAY;
  await m.bringNewGames();
  expect(await m.ids()).toHaveLength(351);
  await m.bringNewGames(); // sem esperar horas
  expect(await m.ids()).toHaveLength(451);
}, 60_000);

it('partida apagada não volta sozinha, mas volta se a pessoa pedir', async () => {
  const m = await modules();
  await m.importers.keepGames([m.first]);
  count = 3;
  await m.bringNewGames();
  await m.games.deleteGame('chesscom-1002');
  localStorage.removeItem('xadrez.partidas-novas');
  await m.bringNewGames();
  expect(await m.ids()).not.toContain('chesscom-1002');
  const { games } = await m.importers.fetchChessCom('ana', 25);
  await m.importers.keepGames([m.importers.toSavedGame(games[0], 'chesscom', 'ana')!]);
  expect(await m.ids()).toContain('chesscom-1002');
});

it('falha do site não adia a próxima busca por horas', async () => {
  const m = await modules();
  await m.importers.keepGames([m.first]);
  count = 2;
  down = true;
  await m.bringNewGames();
  down = false;
  clock += 11 * 60_000;
  await m.bringNewGames();
  expect(await m.ids()).toHaveLength(2);
});

it('partida que já veio como PGN não duplica e ganha os dados do site', async () => {
  const m = await modules();
  await m.games.saveGame({ ...m.first, id: 'import-1', source: 'import', url: undefined, userColor: undefined, accuracy: { w: 90, b: 80 } });
  expect(await m.importers.keepGames([m.first])).toMatchObject({ added: [], existing: 1, ids: ['import-1'] });
  expect(await m.ids()).toEqual(['import-1']);
  expect(await m.games.getGame('import-1')).toMatchObject({ source: 'chesscom', url: m.first.url, userColor: 'w', accuracy: { w: 90, b: 80 } });
  expect((await m.importers.keepGames([m.first])).existing).toBe(1);
});

it('sabe se há partidas mais antigas e explica o limite do site', async () => {
  const m = await modules();
  count = 30;
  expect(await m.importers.fetchChessCom('ana', 25)).toMatchObject({ more: true, games: { length: 25 } });
  expect(await m.importers.fetchChessCom('ana', 30)).toMatchObject({ more: false, games: { length: 30 } });
  down = true;
  await expect(m.importers.fetchChessCom('ana', 25)).rejects.toMatchObject({ kind: 'busy' });
});
