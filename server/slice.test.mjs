import { describe, expect, it } from 'vitest';
import { slice } from './slice.mjs';

const file = () => new Response('0123456789', { headers: { 'Content-Type': 'audio/mpeg', 'X-Content-Type-Options': 'nosniff' } });

describe('áudio em pedaços', () => {
  it.each([
    ['bytes=0-1', '01', 'bytes 0-1/10'],
    ['bytes=4-', '456789', 'bytes 4-9/10'],
    ['bytes=8-99', '89', 'bytes 8-9/10'],
    ['bytes=-3', '789', 'bytes 7-9/10'],
  ])('%s', async (range, body, part) => {
    const reply = await slice(file(), range);
    expect(reply.status).toBe(206);
    expect(reply.headers.get('Content-Range')).toBe(part);
    expect(reply.headers.get('Content-Type')).toBe('audio/mpeg');
    expect(reply.headers.get('X-Content-Type-Options')).toBe('nosniff');
    expect(await reply.text()).toBe(body);
  });
  it.each([null, 'bytes=-', 'bytes=0-1,4-5', 'linhas=1-2'])('%s leva o arquivo inteiro', async (range) => {
    const reply = await slice(file(), range);
    expect(reply.status).toBe(200);
    expect(reply.headers.get('Accept-Ranges')).toBe('bytes');
    expect(await reply.text()).toBe('0123456789');
  });
  it('pedaço depois do fim', async () => expect((await slice(file(), 'bytes=10-')).status).toBe(416));
  it('arquivo que não existe passa direto', async () => expect((await slice(new Response('x', { status: 404 }), 'bytes=0-1')).status).toBe(404));
});
