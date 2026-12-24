import { beforeEach, describe, expect, it, vi } from 'vitest';
import { installFakeDb } from './fakeIndexedDb';

const game = { id: 'a', pgn: '1. e4', createdAt: 1, white: 'ana', black: 'rui', result: '1-0', source: 'bot', plies: 1 };
const good = { app: 'xadrez', version: 1, createdAt: 1, data: [['lesson', 'n0-01', { done: true, best: 1, attempts: 1 }]], games: [game] };
const file = (more: object) => JSON.stringify({ ...good, ...more });

async function modules() {
  installFakeDb();
  vi.resetModules();
  const [backup, data, games, profile] = await Promise.all([import('./backup'), import('./data'), import('./games'), import('./profile')]);
  return { ...backup, data, games, profile };
}
let m: Awaited<ReturnType<typeof modules>>;
beforeEach(async () => void (m = await modules()));

describe('ler a cópia', () => {
  it('aceita um arquivo deste app', () => {
    expect(m.parseBackup(JSON.stringify(good))).toMatchObject({ games: [{ id: 'a' }], ignored: 0, createdAt: 1 });
  });
  it('recusa outros arquivos', () => {
    for (const bad of ['oi', '[]', '{}', file({ version: 2 }), file({ data: [['_chg', 'x', {}]], games: [{ id: 1 }] })]) expect(() => m.parseBackup(bad)).toThrow('invalid');
  });
  it('deixa de fora o que não serve e conta quanto foi', () => {
    const { data, ignored } = m.parseBackup(file({ data: [...good.data, ['_chg', 'x', {}], ['coach', 'x', { html: 1 }], ['lesson', 5, {}], ['puzzle', 'p', 'texto'], ['analysis', 'a', { positions: 'x' }], null] }));
    expect(data).toHaveLength(1);
    expect(ignored).toBe(6);
  });
  it('perfil adulterado não traz HTML nem link perigoso', () => {
    const evil = '"><img src=x onerror=alert(1)>';
    const { data, games } = m.parseBackup(file({ data: [['profile', 'me', { name: 'Zé', avatar: { piece: evil, color: evil } }]], games: [{ ...game, url: 'javascript:alert(1)', white: { toString: 1 }, digest: 'x' }] }));
    expect(data[0][2]).toMatchObject({ name: 'Zé', avatar: { piece: 'knight', color: 'green' } });
    expect(JSON.stringify([data, games])).not.toMatch(/onerror|javascript/);
    expect(games[0].white).toBe('?');
  });
});

describe('restaurar', () => {
  it('junta em vez de desfazer o progresso', async () => {
    await m.data.putData('lesson', 'n0-01', { done: true, best: 1, attempts: 2 });
    await m.data.putData('puzzle', 'novo', { tries: 1 });
    await m.profile.updateProfile({ puzzle: { r: 900, n: 30 }, streak: { days: 5, best: 9, last: '2026-12-20' } });
    await m.games.saveGame({ ...game, id: 'minha' } as never);
    await m.restoreBackup(m.parseBackup(file({ data: [['lesson', 'n0-01', { done: false, best: 0.5, attempts: 1 }], ['lesson', 'n0-02', { done: true, best: 1, attempts: 1 }], ['profile', 'me', { puzzle: { r: 700, n: 10 }, streak: { days: 1, best: 2, last: '2026-01-01' } }]] })));
    expect(await m.data.getData('lesson', 'n0-01')).toMatchObject({ done: true, best: 1 });
    expect(await m.data.getData('lesson', 'n0-02')).toMatchObject({ done: true });
    expect(await m.data.getData('puzzle', 'novo')).toEqual({ tries: 1 });
    expect(await m.profile.reloadProfile()).toMatchObject({ puzzle: { r: 900, n: 30 }, streak: { best: 9 } });
    expect((await m.games.listGames()).map((one) => one.id).sort()).toEqual(['a', 'minha']);
  });
  it('ida e volta num aparelho vazio traz tudo', async () => {
    await m.restoreBackup(m.parseBackup(JSON.stringify(good)));
    const text = await m.createBackup();
    const other = await modules();
    await other.restoreBackup(other.parseBackup(text));
    expect(await other.games.getGame('a')).toEqual(game);
    expect(await other.data.getData('lesson', 'n0-01')).toEqual(good.data[0][2]);
  });
});

it('zerar o progresso mantém escolhas, partidas e repertório', async () => {
  await m.profile.updateProfile({ name: 'Zé', autoImport: false, puzzle: { r: 900, n: 30 } });
  await m.data.putData('train', 'myrep', { lines: [1] });
  await m.data.putData('train', 'calc', 5);
  await m.games.saveGame(game as never);
  await m.resetProgress();
  expect(await m.profile.loadProfile()).toMatchObject({ name: 'Zé', autoImport: false, puzzle: { r: 600, n: 0 } });
  expect(await m.data.getData('train', 'myrep')).toBeDefined();
  expect(await m.data.getData('train', 'calc')).toBeUndefined();
  expect(await m.games.getGame('a')).toBeDefined();
});
