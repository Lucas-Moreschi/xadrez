import { createServer } from 'node:http';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { openDatabase } from './sqlite.mjs';

// O servidor de verdade sobre um banco em memória, com uma API de mentira no lugar da Anthropic: nada sai desta máquina.

const PASSWORD = 'ab'.repeat(32);
const DAY = 86_400_000;
let fake;
let worker;
let netOf;
/** como a API de mentira responde */
let answer;
let calls;

const events = ({ text = ['Oi ', 'mundo'], stop = 'end_turn', usage = { input_tokens: 1000, output_tokens: 100 } }) => [
  { type: 'message_start', message: { id: 'm', type: 'message', role: 'assistant', model: 'claude-opus-5-6', content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 1000, output_tokens: 0 } } },
  { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
  ...text.map((part) => ({ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: part } })),
  { type: 'content_block_stop', index: 0 },
  { type: 'message_delta', delta: { stop_reason: stop, stop_sequence: null }, usage },
  { type: 'message_stop' },
];

beforeAll(async () => {
  fake = createServer(async (req, res) => {
    calls++;
    req.resume();
    if (answer.status) return void res.writeHead(answer.status, { 'Content-Type': 'application/json' }).end('{"type":"error","error":{"type":"invalid_request_error","message":"x"}}');
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    for (const event of events(answer)) {
      res.write(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`);
      if (answer.slow) await new Promise((resolve) => setTimeout(resolve, 20));
    }
    res.end();
  });
  await new Promise((resolve) => fake.listen(0, '127.0.0.1', resolve));
  vi.stubEnv('ANTHROPIC_BASE_URL', `http://127.0.0.1:${fake.address().port}`);
  ({ default: worker, netOf } = await import('./worker.mjs'));
});
afterAll(() => {
  vi.unstubAllEnvs();
  fake.close();
});

let env;
let pending;
beforeEach(() => {
  answer = {};
  calls = 0;
  pending = [];
  env = { DB: openDatabase(':memory:'), INVITE_CODE: 'convite', ANTHROPIC_API_KEY: 'chave-de-mentira' };
});
const call = (path, body, { token, ip = '1.1.1.1', headers } = {}) =>
  worker.fetch(
    new Request(`https://xadrez.test/api/${path}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': ip, ...(token ? { Authorization: `Bearer ${token}` } : {}), ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
    env,
    { waitUntil: (work) => pending.push(work) },
  );
const register = async (name = 'Ana') => (await call('register', { name, password: PASSWORD, invite: 'convite' })).json();
const usage = () => env.DB.prepare('SELECT SUM(requests) AS requests, SUM(usd) AS usd, SUM(output) AS output FROM coach_usage').first();
const ask = (token) => call('coach', { kind: 'move', lang: 'pt', facts: { played: 'e4' } }, { token });

describe('gasto do treinador', () => {
  it('pedidos ao mesmo tempo não passam do teto do mês', async () => {
    const { token } = await register();
    env.COACH_MONTHLY_USD = '1';
    const replies = await Promise.all(Array.from({ length: 12 }, () => ask(token)));
    const accepted = replies.filter((reply) => reply.status === 200).length;
    expect(accepted).toBeGreaterThan(0);
    expect(accepted).toBeLessThan(12);
    expect(calls).toBe(accepted);
    await Promise.all(replies.map((reply) => reply.text()));
    await Promise.all(pending);
    expect((await usage()).usd).toBeCloseTo(accepted * (0.004 + 0.002), 6);
  });

  it('nem do limite do dia', async () => {
    const { token } = await register();
    env.COACH_DAILY_LIMIT = '3';
    const replies = await Promise.all(Array.from({ length: 8 }, () => ask(token)));
    expect(replies.filter((reply) => reply.status === 200)).toHaveLength(3);
    expect(await replies.find((reply) => reply.status === 429).json()).toEqual({ error: 'daily' });
  });

  it('quem cancela no meio paga a resposta inteira', async () => {
    const { token } = await register();
    answer = { slow: true };
    const reply = await ask(token);
    await reply.body.cancel();
    await Promise.all(pending);
    expect(await usage()).toMatchObject({ requests: 1, output: 100 });
  });

  it('soma as tentativas de todos os modelos', async () => {
    const { token } = await register();
    const tokens = { input_tokens: 1000, output_tokens: 100, cache_read_input_tokens: 0, cache_creation_input_tokens: 0, cache_creation: null };
    answer = { usage: { ...tokens, iterations: [{ type: 'message', model: 'claude-opus-5-6', ...tokens }, { type: 'fallback_message', model: 'claude-opus-4-8', ...tokens }] } };
    await (await ask(token)).text();
    await Promise.all(pending);
    expect((await usage()).usd).toBeCloseTo(0.006 + 0.0075, 6);
  });

  it('falha antes de começar devolve o pedido', async () => {
    const { token } = await register();
    answer = { status: 400 };
    expect((await ask(token)).status).toBe(502);
    expect(await usage()).toMatchObject({ requests: 0, usd: 0 });
  });

  it('diz ao app como a resposta terminou', async () => {
    const { token } = await register();
    const said = async (how) => ((answer = how), (await ask(token)).text());
    expect(await said({})).toBe('Oi mundo\u0004');
    expect(await said({ stop: 'max_tokens' })).toBe('Oi mundo');
    expect(await said({ stop: 'refusal' })).toBe('Oi mundo\u0018');
    expect(await said({ stop: 'refusal', text: [] })).toMatch(/^Não consegui.*\u0005$/);
  });

  it('apagar a conta não zera o gasto do mês', async () => {
    const { token } = await register();
    await (await ask(token)).text();
    await Promise.all(pending);
    const before = (await usage()).usd;
    expect((await call('delete-account', { password: PASSWORD }, { token })).status).toBe(200);
    expect((await usage()).usd).toBeCloseTo(before, 9);
  });
});

describe('travas', () => {
  it('IPv6 conta a rede, não o endereço', () => {
    expect(netOf('2001:db8:1:2:aaaa::1')).toBe(netOf('2001:0db8:0001:0002:ffff:1:2:3'));
    expect(netOf('2001:db8:1:2::1')).not.toBe(netOf('2001:db8:1:3::1'));
    expect(netOf('2001:db8::1')).toBe('2001:db8:0:0');
    expect(netOf('::ffff:1.2.3.4')).toBe('::ffff:1.2.3.4');
  });

  it('chutes de muitos lugares param, mas a dona da conta continua entrando', async () => {
    const { recovery } = await register();
    const login = (password, ip) => call('login', { name: 'ana', password }, { ip });
    let last;
    for (let i = 0; i < 55; i++) last = await login('cd'.repeat(32), `9.9.${i}.1`);
    expect(await last.json()).toEqual({ error: 'accountBusy' });
    expect((await login(PASSWORD, '8.8.8.8')).status).toBe(429);
    expect((await login(PASSWORD, '1.1.1.1')).status).toBe(200); // de onde já tinha entrado
    expect((await call('recover', { name: 'ana', code: recovery, password: PASSWORD }, { ip: '8.8.4.4' })).status).toBe(200);
  });

  it('chutes do convite param mesmo trocando de endereço', async () => {
    let last;
    for (let i = 0; i < 101; i++) last = await call('register', { name: 'Rui', password: PASSWORD, invite: `x${i}` }, { ip: `9.${i}.1.1` });
    expect(last.status).toBe(429);
  });
});

describe('sessões e pedidos', () => {
  it('a validade recomeça com o uso e acaba sem ele', async () => {
    const { token } = await register();
    const age = (days) => env.DB.prepare('UPDATE sessions SET seen = ?, created = 1').bind(Date.now() - days * DAY).run();
    await age(80);
    expect((await call('ranking', undefined, { token })).status).toBe(200);
    expect((await env.DB.prepare('SELECT seen FROM sessions').first()).seen).toBeGreaterThan(Date.now() - 60_000);
    await age(91);
    expect((await call('ranking', undefined, { token })).status).toBe(401);
  });

  it('recusa pedido de outro site e corpo que não é JSON', async () => {
    expect((await call('login', {}, { headers: { Origin: 'https://outro.test' } })).status).toBe(403);
    expect((await call('login', {}, { headers: { 'Content-Type': 'text/plain' } })).status).toBe(415);
    expect((await call('login', { name: 'x', password: PASSWORD }, { headers: { Origin: 'https://xadrez.test' } })).status).toBe(401);
  });

  it('conta cheia avisa em vez de crescer sem fim', async () => {
    const { token } = await register();
    env.ACCOUNT_LIMIT = '2000';
    const send = (k) => call('sync', { v: 2, since: 1e9, changes: [{ k, t: 1, v: 'x'.repeat(1500) }] }, { token });
    expect((await send('coach:a')).status).toBe(200);
    expect((await send('coach:b')).status).toBe(200);
    expect(await (await send('coach:c')).json()).toEqual({ error: 'full' });
  });
});
