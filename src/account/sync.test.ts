import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installFakeDb, installFakeStorage } from '../storage/fakeIndexedDb';

// A sincronização inteira, do banco do navegador ao servidor de verdade (server/worker.mjs sobre SQLite em memória),
// com vários aparelhos, cada um com seu banco e seu relógio.

const SERVER = ['../../server/worker.mjs', '../../server/sqlite.mjs'];
const PASSWORD = 'ab'.repeat(32);
const realNow = Date.now.bind(Date);
let skew = 0;
let network: 'ok' | 'offline' | 'loseReply' = 'ok';
let handle: (request: Request) => Promise<Response>;

beforeEach(async () => {
  network = 'ok';
  skew = 0;
  vi.spyOn(Date, 'now').mockImplementation(() => realNow() + skew);
  const [{ default: worker }, { openDatabase }] = await Promise.all(SERVER.map((path) => import(/* @vite-ignore */ path)));
  const env = { DB: openDatabase(':memory:'), LOCAL: '1' };
  handle = async (request) => {
    const device = skew;
    skew = 0; // o servidor tem a hora certa
    try {
      return await worker.fetch(request, env, { waitUntil: () => undefined });
    } finally {
      skew = device;
    }
  };
  vi.stubGlobal('fetch', async (path: string, init: RequestInit) => {
    if (network === 'offline') throw new TypeError('sem rede');
    const response = await handle(new Request(`http://localhost${path}`, init));
    if (network === 'loseReply' && String(init.body).includes('"k"')) throw new TypeError('caiu no meio');
    return response;
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const post = async (path: string, body: unknown, token = '') =>
  (await handle(new Request(`http://localhost/api/${path}`, { method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` } }))).json();
const register = (name: string) => post('register', { name, password: PASSWORD });
const login = (name: string) => post('login', { name, password: PASSWORD });

/** Um aparelho (ou navegador) separado. `use` faz dele o que está em uso. */
async function newDevice(clock = 0) {
  installFakeDb();
  installFakeStorage();
  const mine = { indexedDB: globalThis.indexedDB, localStorage: globalThis.localStorage };
  vi.resetModules();
  const [data, games, profile, sync, api] = await Promise.all([
    import('../storage/data'),
    import('../storage/games'),
    import('../storage/profile'),
    import('./sync'),
    import('./api'),
  ]);
  const use = () => {
    for (const [name, value] of Object.entries(mine)) vi.stubGlobal(name, value);
    skew = clock;
  };
  use();
  return { data, games, profile, sync, api, use };
}

const game = (id: string, more = {}) => ({ id, createdAt: 1, source: 'bot' as const, white: 'a', black: 'b', result: '1-0', pgn: '1. e4', plies: 1, ...more });

describe('sincronização', () => {
  it('soma o que dois aparelhos fizeram sem se ver', async () => {
    const [a, tokenB] = [await newDevice(), register('Zé')];
    const first = await tokenB;
    a.api.setSession(first);
    await a.data.putData('train', 'calc', { tries: 10, wins: 5, at: 1 });
    await a.sync.syncNow();
    const b = await newDevice();
    b.api.setSession(await login('Zé'));
    await b.sync.syncNow();
    expect(await b.data.getData('train', 'calc')).toMatchObject({ tries: 10 });

    await b.data.updateData('train', 'calc', { tries: 0, wins: 0, at: 0 }, (old) => ({ ...old, tries: old.tries + 3 }));
    a.use();
    await a.data.updateData('train', 'calc', { tries: 0, wins: 0, at: 0 }, (old) => ({ ...old, tries: old.tries + 2, wins: old.wins + 2 }));
    await a.sync.syncNow();
    b.use();
    await b.sync.syncNow();
    a.use();
    await a.sync.syncNow();
    expect(await a.data.getData('train', 'calc')).toMatchObject({ tries: 15, wins: 7 });
    expect(await a.sync.unsent()).toBe(0);
    b.use();
    expect(await b.data.getData('train', 'calc')).toMatchObject({ tries: 15, wins: 7 });
  });

  it('relógio errado não prende nem perde mudanças', async () => {
    const day = 86_400_000;
    const late = await newDevice(-400 * day);
    late.api.setSession(await register('Zé'));
    await late.data.putData('coach', 'x', 'velho');
    await late.sync.syncNow();
    const early = await newDevice(400 * day);
    early.api.setSession(await login('Zé'));
    await early.sync.syncNow();
    await early.data.putData('coach', 'x', 'do futuro');
    await early.sync.syncNow();
    expect(await early.sync.unsent()).toBe(0);
    late.use();
    await late.sync.syncNow();
    expect(await late.data.getData('coach', 'x')).toBe('do futuro');
    await late.data.putData('coach', 'x', 'novo');
    await late.sync.syncNow();
    expect(await late.sync.unsent()).toBe(0);
    early.use();
    await early.sync.syncNow();
    expect(await early.data.getData('coach', 'x')).toBe('novo');
  });

  it('só dá por enviado o que o servidor confirmou', async () => {
    const a = await newDevice();
    a.api.setSession(await register('Zé'));
    await a.sync.syncNow();
    await a.data.putData('train', 'calc', { tries: 1 });
    network = 'offline';
    await expect(a.sync.syncNow()).rejects.toThrow();
    expect(await a.sync.unsent()).toBe(1);
    expect(a.sync.syncFailed()).toBe(true);

    // A mudança chega, mas a resposta se perde; repetir não conta duas vezes.
    network = 'loseReply';
    await expect(a.sync.syncNow()).rejects.toThrow();
    expect(await a.sync.unsent()).toBe(1);
    await a.data.updateData('train', 'calc', { tries: 0 }, (old) => ({ tries: old.tries + 1 }));
    network = 'ok';
    await a.sync.syncNow();
    expect(await a.sync.unsent()).toBe(0);
    expect(await a.data.getData('train', 'calc')).toEqual({ tries: 2 });
    expect(a.sync.syncFailed()).toBe(false);
  });

  it('aparelho novo com perfil recém-criado não apaga os ratings da conta', async () => {
    const a = await newDevice();
    a.api.setSession(await register('Zé'));
    await a.profile.updateProfile((p) => ({ ...p, puzzle: { r: 1500, n: 40 } }));
    await a.sync.syncNow();
    const b = await newDevice();
    await b.profile.updateProfile({ name: 'novo aqui' });
    b.api.setSession(await login('Zé'));
    await b.sync.syncNow();
    expect((await b.profile.reloadProfile()).puzzle).toEqual({ r: 1500, n: 40 });
  });

  it('partida apagada em um aparelho não volta pelo outro', async () => {
    const a = await newDevice();
    a.api.setSession(await register('Zé'));
    await a.games.saveGame(game('g1'));
    await a.data.putData('analysis', 'g1', { ok: 1 });
    await a.sync.syncNow();
    const b = await newDevice();
    b.api.setSession(await login('Zé'));
    await b.sync.syncNow();
    expect(await b.games.getGame('g1')).toBeDefined();
    await b.games.updateGame('g1', (old) => ({ ...old, event: 'nota' }));
    a.use();
    await a.games.deleteGame('g1');
    await a.sync.syncNow();
    b.use();
    await b.sync.syncNow();
    expect(await b.games.getGame('g1')).toBeUndefined();
    expect(await b.data.getData('analysis', 'g1')).toBeUndefined();
    expect(await b.games.wasDeleted('g1')).toBe(true);
    expect(await b.sync.unsent()).toBe(0);
  });

  it('passa muitos registros em várias páginas e avisa o que é grande demais', async () => {
    const a = await newDevice();
    a.api.setSession(await register('Zé'));
    for (let i = 0; i < 620; i++) await a.data.putData('coach', `n${i}`, i);
    await a.data.putData('coach', 'enorme', 'x'.repeat(400_001));
    expect(await a.sync.syncNow()).toMatchObject({ sent: 620, tooBig: 1 });
    expect(await a.sync.unsent()).toBe(1);
    const b = await newDevice();
    b.api.setSession(await login('Zé'));
    expect((await b.sync.syncNow()).received).toBe(620);
  }, 60_000);

  it('dados de outra conta não saem sem a pessoa escolher; ao juntar, vão inteiros', async () => {
    const a = await newDevice();
    a.api.setSession(await register('Zé'));
    await a.games.saveGame(game('g1'));
    await a.sync.syncNow();
    const ana = await register('Ana');
    expect(a.sync.otherOwner('Ana')).toBe('Zé');
    a.api.setSession(ana);
    expect(await a.sync.syncNow()).toMatchObject({ sent: 0 });
    await a.sync.adoptDevice('Ana');
    expect(await a.sync.syncNow()).toMatchObject({ sent: 1 });
  });

  it('dados sincronizados pela versão antiga são conferidos uma vez', async () => {
    const a = await newDevice();
    const session = await register('Zé');
    a.api.setSession(session);
    await post('sync', { since: 0, changes: [{ k: 'coach:lá', t: 5, v: 1 }] }, session.token);
    await a.data.putData('coach', 'presa', 'nunca saiu');
    localStorage.setItem('xadrez.sync', JSON.stringify({ user: 'Zé', cursor: 1, pushed: 9e15, at: 7 }));
    expect(await a.sync.unsent()).toBeNull();
    expect(await a.sync.syncNow()).toMatchObject({ sent: 1, received: 1 });
    expect(await a.sync.unsent()).toBe(0);
  });

  it('sessão encerrada pelo servidor sai da conta e avisa, sem perder os dados', async () => {
    const a = await newDevice();
    a.api.setSession(await register('Zé'));
    await a.data.putData('coach', 'x', 1);
    const other = await login('Zé');
    await post('logout-others', {}, other.token);
    await expect(a.sync.syncNow()).rejects.toMatchObject({ code: 'login' });
    expect(a.api.getSession()).toBeNull();
    expect(a.api.endedSession()).toBe('Zé');
    expect(await a.data.getData('coach', 'x')).toBe(1);
  });

  it('conta apagada e criada de novo recebe tudo o que há no aparelho', async () => {
    const a = await newDevice();
    const session = await register('Zé');
    a.api.setSession(session);
    await a.data.putData('coach', 'x', 1);
    await a.sync.syncNow();
    await post('delete-account', { password: PASSWORD }, session.token);
    await new Promise((resolve) => setTimeout(resolve, 5));
    a.api.setSession(await register('Zé'));
    expect(await a.sync.syncNow()).toMatchObject({ sent: 1 });
  });

  it('recusa senhas óbvias antes de mandar qualquer coisa', async () => {
    const a = await newDevice();
    network = 'offline';
    for (const password of ['12345678', 'aaaaaaaa', 'senha1234', 'fulano99']) {
      await expect(a.api.signIn('register', { name: 'Fulano', password, invite: '' })).rejects.toMatchObject({ code: 'weakPassword' });
    }
  });
});
