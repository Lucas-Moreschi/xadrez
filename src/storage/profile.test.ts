import { beforeEach, expect, it, vi } from 'vitest';
import { installFakeDb, type FakeDb } from './fakeIndexedDb';

let db: FakeDb;
/** Cada importação nova é outra aba: memória própria, o mesmo banco. */
const tab = async () => {
  vi.resetModules();
  return import('./profile');
};
const saved = () => db.tables.get('xadrez-dados')!.get('profile:me') as Record<string, unknown>;
beforeEach(() => {
  db = installFakeDb();
});

it('mudanças feitas ao mesmo tempo não se sobrescrevem', async () => {
  const { updateProfile } = await tab();
  await Promise.all([
    updateProfile({ name: 'Ana' }),
    updateProfile((now) => ({ avatar: { ...now.avatar, piece: 'queen' } })),
    updateProfile((now) => ({ avatar: { ...now.avatar, color: 'purple' } })),
    updateProfile({ placedLevel: 1 }),
  ]);
  expect(saved()).toMatchObject({ name: 'Ana', avatar: { piece: 'queen', color: 'purple' }, placedLevel: 1 });
});

it('duas abas: a mais antiga não desfaz o perfil da outra', async () => {
  const b = await tab();
  await b.loadProfile();
  const a = await tab();
  await a.updateProfile({ puzzle: { r: 900, n: 12 } });
  await b.updateProfile({ minutesPerDay: 60 });
  expect(saved()).toMatchObject({ puzzle: { r: 900, n: 12 }, minutesPerDay: 60 });
});

it('uma leitura que falha não zera o perfil', async () => {
  const first = await tab();
  await first.updateProfile({ name: 'Ana', puzzle: { r: 1450, n: 300 }, streak: { days: 40, best: 40, last: '2026-12-23' } });
  const { loadProfile, updateProfile } = await tab();
  db.failReads = 1;
  expect(await loadProfile()).toMatchObject({ name: 'Ana', puzzle: { r: 1450 } });
  db.failReads = 1;
  await expect(updateProfile({ minutesPerDay: 15 })).rejects.toThrow('conexão perdida');
  await updateProfile({ minutesPerDay: 15 });
  expect(saved()).toMatchObject({ name: 'Ana', puzzle: { r: 1450, n: 300 }, streak: { days: 40 }, minutesPerDay: 15 });
});

it('perfil estragado no banco não derruba o app', async () => {
  const { loadProfile, updateProfile, AVATAR_PIECES } = await tab();
  await updateProfile({ avatar: null as never, puzzle: 'x' as never, name: 'Ana' });
  const profile = await loadProfile();
  expect(AVATAR_PIECES).toContain(profile.avatar.piece);
  expect(profile).toMatchObject({ name: 'Ana', puzzle: { r: 600, n: 0 } });
});
