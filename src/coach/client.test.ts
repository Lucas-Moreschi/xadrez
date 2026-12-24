import { afterEach, expect, it, vi } from 'vitest';
import { installFakeStorage } from '../storage/fakeIndexedDb';
import { askCoach } from './client';

afterEach(() => vi.unstubAllGlobals());

const reply = (parts: string[], breaks = false) => {
  installFakeStorage();
  const body = new ReadableStream({
    pull(stream) {
      const part = parts.shift();
      if (part !== undefined) stream.enqueue(new TextEncoder().encode(part));
      else if (breaks) stream.error(new TypeError('caiu'));
      else stream.close();
    },
  });
  vi.stubGlobal('fetch', async () => new Response(body));
};
const ask = async () => {
  const seen: string[] = [];
  return { ...(await askCoach({ kind: 'move', lang: 'pt', facts: {} }, (text) => seen.push(text))), seen };
};

it('resposta inteira: tira a marca do texto', async () => {
  reply(['O cavalo ', 'cai.', '\u0004']);
  const { text, end, seen } = await ask();
  expect([text, end]).toEqual(['O cavalo cai.', 'done']);
  expect(seen.join('')).not.toContain('\u0004');
});
it('resposta de teste não é para guardar', async () => {
  reply(['Oi\u0005']);
  expect(await ask()).toMatchObject({ text: 'Oi', end: 'once' });
});
it('sem a marca, ou com a conexão caindo, a resposta está cortada', async () => {
  reply(['O cavalo ']);
  expect(await ask()).toMatchObject({ text: 'O cavalo', end: 'cut' });
  reply(['O cavalo '], true);
  expect(await ask()).toMatchObject({ text: 'O cavalo', end: 'cut' });
});
