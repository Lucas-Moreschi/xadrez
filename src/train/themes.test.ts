import { readFileSync } from 'node:fs';
import { afterEach, expect, it, vi } from 'vitest';
import { nearestBand } from './puzzles';
import { themesFor } from './themes';

const index = JSON.parse(readFileSync('public/puzzles/index.json', 'utf8')) as { bands: Record<string, { themes: Record<string, number> }> };
afterEach(() => vi.unstubAllGlobals());

it('cada nível vê de 6 a 8 temas, todos com problemas perto do nível dele', () => {
  for (const [level, rating] of [500, 800, 1200, 1500, 1800].entries()) {
    const list = themesFor(level);
    expect(list.length).toBeGreaterThanOrEqual(6);
    expect(list.length).toBeLessThanOrEqual(8);
    const near = Object.keys(index.bands).map(Number).filter((band) => Math.abs(band - rating) <= 200);
    for (const theme of list) expect(near.some((band) => index.bands[band].themes[theme.id] > 0), `nível ${level}: ${theme.id}`).toBe(true);
  }
});
it('os temas fracos da pessoa vêm primeiro, sem repetir', () => {
  const list = themesFor(1, ['skewer', 'pin']).map((theme) => theme.id);
  expect(list.slice(0, 2)).toEqual(['skewer', 'pin']);
  expect(new Set(list).size).toBe(list.length);
});
it('tema que não existe na faixa da pessoa leva ao rating mais próximo em que existe', async () => {
  vi.stubGlobal('document', { baseURI: 'http://localhost/' });
  vi.stubGlobal('fetch', async () => ({ ok: true, json: async () => index }));
  const far = await nearestBand('dovetailMate', 400);
  expect(far).toBeGreaterThan(400);
  expect(index.bands[far!].themes.dovetailMate).toBeGreaterThan(0);
  expect(await nearestBand('nadaDisso', 400)).toBeNull();
});
