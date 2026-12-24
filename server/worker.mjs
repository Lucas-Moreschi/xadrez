// O servidor do Xadrez na Cloudflare (Workers + banco D1). Mesmas rotas e respostas de index.mjs, que roda em Node.
// Os arquivos do app (dist/) são entregues direto pela Cloudflare; só /api/* passa por aqui.
//
// O plano grátis dá 10 ms de processamento por pedido. Por isso a senha já chega derivada pelo navegador
// (src/account/api.ts) e quem junta o progresso é o banco, em SQL.
//
// LOCAL=1 (só em `npm run worker`): sem código de convite e treinador sem login.
import { cleanRequest, costOf, explain, explainMock, isApiError, isAuthError, MODEL } from './coach.mjs';

const MAX_BODY = 1_900_000; // o D1 aceita textos de até 2 MB
const MAX_VALUE = 400_000;
const PAGE = 500;
const WINDOW = 10 * 60_000;

class HttpError extends Error {
  constructor(status, code) {
    super(code);
    this.status = status;
    this.code = code;
  }
}

const JSON_HEADERS = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' };
const json = (status, body) => new Response(JSON.stringify(body), { status, headers: JSON_HEADERS });

async function readBody(request, limit) {
  if (Number(request.headers.get('Content-Length') ?? 0) > limit) throw new HttpError(413, 'tooLarge');
  const bytes = await request.arrayBuffer();
  if (bytes.byteLength > limit) throw new HttpError(413, 'tooLarge');
  const text = new TextDecoder().decode(bytes) || '{}';
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    throw new HttpError(400, 'badJson');
  }
  if (!body || typeof body !== 'object') throw new HttpError(400, 'badJson');
  return { text, body };
}

// ---------- contas ----------

const hex = (buffer) => [...new Uint8Array(buffer)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
const sha = async (text) => hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
const random = (size) => hex(crypto.getRandomValues(new Uint8Array(size)));
const nameKey = (name) => name.trim().toLowerCase();
/** A derivação lenta já foi feita no navegador; aqui basta um resumo com sal, para o banco não guardar o que serve de senha. */
const hashPassword = (derived, salt) => sha(`${salt}:${derived}`);
const isDerived = (value) => typeof value === 'string' && /^[0-9a-f]{64}$/.test(value);

function same(a, b) {
  let diff = a.length ^ b.length;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i % b.length);
  return diff === 0;
}

/** Até 8 tentativas a cada 10 minutos, para travar quem fica chutando senha ou convite. */
async function throttle(env, key) {
  const now = Date.now();
  const row = await env.DB.prepare(
    `INSERT INTO attempts (key, first, count) VALUES (?1, ?2, 1)
     ON CONFLICT (key) DO UPDATE SET count = CASE WHEN first < ?3 THEN 1 ELSE count + 1 END, first = CASE WHEN first < ?3 THEN ?2 ELSE first END
     RETURNING count`,
  ).bind(key, now, now - WINDOW).first();
  if (row.count > 8) throw new HttpError(429, 'tooManyAttempts');
}

async function newSession(env, userId) {
  const token = random(32);
  await env.DB.batch([
    env.DB.prepare('INSERT INTO sessions (token, user_id, created) VALUES (?, ?, ?)').bind(await sha(token), userId, Date.now()),
    env.DB.prepare('DELETE FROM attempts WHERE first < ?').bind(Date.now() - WINDOW),
  ]);
  return token;
}

const bearer = (request) => /^Bearer (.+)$/.exec(request.headers.get('Authorization') ?? '')?.[1];

async function userOf(request, env) {
  const token = bearer(request);
  if (!token) return null;
  return env.DB.prepare('SELECT u.id, u.name FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token = ?').bind(await sha(token)).first();
}

async function requireUser(request, env) {
  const user = await userOf(request, env);
  if (!user) throw new HttpError(401, 'login');
  return user;
}

const ipOf = (request) => request.headers.get('CF-Connecting-IP') ?? '';

async function register(request, env) {
  const { body } = await readBody(request, 4000);
  await throttle(env, `reg:${ipOf(request)}`);
  const name = typeof body.name === 'string' ? body.name.trim() : '';
  if (!/^[\p{L}\p{N}_ .-]{2,24}$/u.test(name)) throw new HttpError(400, 'badName');
  if (!isDerived(body.password)) throw new HttpError(400, 'badPassword');
  // Sem código configurado ninguém cria conta: esquecer de configurar não pode abrir o app para todos.
  if (env.LOCAL !== '1' && (!env.INVITE_CODE || !same(await sha(String(body.invite ?? '')), await sha(env.INVITE_CODE)))) throw new HttpError(403, 'badInvite');
  const salt = random(16);
  const row = await env.DB.prepare('INSERT INTO users (name, key, salt, hash, created) VALUES (?, ?, ?, ?, ?) ON CONFLICT (key) DO NOTHING RETURNING id')
    .bind(name, nameKey(name), salt, await hashPassword(body.password, salt), Date.now())
    .first();
  if (!row) throw new HttpError(409, 'nameTaken');
  return { name, token: await newSession(env, row.id) };
}

async function login(request, env) {
  const { body } = await readBody(request, 4000);
  const key = typeof body.name === 'string' ? nameKey(body.name).slice(0, 60) : '';
  await throttle(env, `login:${ipOf(request)}:${key}`);
  const user = await env.DB.prepare('SELECT id, name, salt, hash FROM users WHERE key = ?').bind(key).first();
  const given = await hashPassword(isDerived(body.password) ? body.password : '', user?.salt ?? 'sem-usuario');
  if (!same(given, user?.hash ?? '0'.repeat(64)) || !user) throw new HttpError(401, 'badLogin');
  return { name: user.name, token: await newSession(env, user.id) };
}

// ---------- sincronização ----------

/**
 * Recebe as mudanças do aparelho e devolve as que ele ainda não viu, em páginas.
 * Em conflito vale a mudança com o horário mais recente. Tudo numa transação só (batch).
 */
async function sync(request, env) {
  const user = await requireUser(request, env);
  const { text, body } = await readBody(request, MAX_BODY);
  const since = Number.isFinite(body.since) ? body.since : 0;
  const changes = Array.isArray(body.changes) ? body.changes : [];
  const statements = [
    env.DB.prepare('SELECT k, v, t, del, seq FROM data WHERE user_id = ? AND seq > ? ORDER BY seq LIMIT ?').bind(user.id, since, PAGE + 1),
  ];
  if (changes.length > 0) {
    statements.push(
      env.DB.prepare(
        `INSERT INTO data (user_id, k, v, t, del, seq)
         SELECT ?1, c.k, CASE WHEN c.del THEN NULL ELSE COALESCE(c.v, 'null') END, c.t, c.del,
           (SELECT COALESCE(MAX(seq), 0) FROM data WHERE user_id = ?1) + ROW_NUMBER() OVER (ORDER BY c.n)
         FROM (
           SELECT key AS n, value ->> '$.k' AS k, value -> '$.v' AS v, CAST(ROUND(value ->> '$.t') AS INTEGER) AS t, COALESCE(value ->> '$.del', 0) = 1 AS del
           FROM json_each(?2, '$.changes')
           WHERE type = 'object' AND json_type(value, '$.k') = 'text' AND json_type(value, '$.t') IN ('integer', 'real')
         ) c
         WHERE length(c.k) <= 200 AND (c.del OR c.v IS NULL OR length(c.v) <= ${MAX_VALUE})
           AND NOT EXISTS (SELECT 1 FROM data d WHERE d.user_id = ?1 AND d.k = c.k AND d.t >= c.t)
         ON CONFLICT (user_id, k) DO UPDATE SET v = excluded.v, t = excluded.t, del = excluded.del, seq = excluded.seq WHERE excluded.t > data.t
         RETURNING k`,
      ).bind(user.id, text),
    );
  }
  statements.push(env.DB.prepare('SELECT COALESCE(MAX(seq), 0) AS seq FROM data WHERE user_id = ?').bind(user.id));
  const results = await env.DB.batch(statements);
  const seen = results[0].results;
  const more = seen.length > PAGE;
  const page = more ? seen.slice(0, PAGE) : seen;
  const sent = new Set(changes.length > 0 ? results[1].results.map((row) => row.k) : []);
  const cursor = more ? page[page.length - 1].seq : results[results.length - 1].results[0].seq;
  // `v` já é JSON no banco: vai para a resposta como está, sem ler e escrever de novo.
  const rows = page.filter((row) => !sent.has(row.k)).map((row) => `{"k":${JSON.stringify(row.k)},"t":${row.t},${row.del ? '"del":true' : `"v":${row.v}`}}`);
  return new Response(`{"cursor":${cursor},"accepted":${sent.size},"more":${more},"changes":[${rows.join(',')}]}`, { headers: JSON_HEADERS });
}

async function ranking(env) {
  const { results } = await env.DB.prepare(
    `SELECT u.name, p.v ->> '$.puzzle' AS puzzle, p.v ->> '$.bots' AS bots, COALESCE(p.v ->> '$.streak.days', 0) AS streak,
       (SELECT COUNT(*) FROM data l WHERE l.user_id = u.id AND l.k >= 'lesson:' AND l.k < 'lesson;' AND l.del = 0) AS lessons
     FROM users u LEFT JOIN data p ON p.user_id = u.id AND p.k = 'profile:me' AND p.del = 0 ORDER BY u.id`,
  ).all();
  return results.map((row) => ({ ...row, puzzle: JSON.parse(row.puzzle ?? 'null'), bots: JSON.parse(row.bots ?? 'null') }));
}

// ---------- treinador ----------

const today = () => new Date().toISOString().slice(0, 10);
const dailyLimit = (env) => Number(env.COACH_DAILY_LIMIT ?? 40);
const monthlyUsd = (env) => Number(env.COACH_MONTHLY_USD ?? 60);
const whoIs = (user) => (user ? `u${user.id}` : 'local');

async function coachBudget(env, who) {
  const day = today();
  const [mine, month] = await env.DB.batch([
    env.DB.prepare('SELECT requests FROM coach_usage WHERE day = ? AND who = ?').bind(day, who),
    env.DB.prepare('SELECT COALESCE(SUM(usd), 0) AS usd FROM coach_usage WHERE day >= ?').bind(`${day.slice(0, 7)}-01`),
  ]);
  return { usedToday: mine.results[0]?.requests ?? 0, dailyLimit: dailyLimit(env), monthUsd: month.results[0].usd, monthlyUsd: monthlyUsd(env) };
}

async function coach(request, env, ctx) {
  const user = await userOf(request, env);
  if (env.LOCAL !== '1' && !user) throw new HttpError(401, 'login');
  const who = whoIs(user);
  const ask = cleanRequest((await readBody(request, 64_000)).body);
  if (!ask) throw new HttpError(400, 'badRequest');
  const mock = env.COACH_MOCK === '1';
  if (!mock && !env.ANTHROPIC_API_KEY) throw new HttpError(503, 'noKey');
  if ((await coachBudget(env, who)).monthUsd >= monthlyUsd(env)) throw new HttpError(429, 'budget');
  // Reserva o pedido antes de chamar a API: vários ao mesmo tempo não passam do limite.
  const day = today();
  const slot = await env.DB.prepare(
    `INSERT INTO coach_usage (day, who, requests) VALUES (?, ?, 1)
     ON CONFLICT (day, who) DO UPDATE SET requests = requests + 1 WHERE requests < ? RETURNING requests`,
  ).bind(day, who, dailyLimit(env)).first();
  if (!slot) throw new HttpError(429, 'daily');

  const { readable, writable } = new TransformStream();
  const writer = writable.getWriter();
  const encoder = new TextEncoder();
  let begin;
  const started = new Promise((resolve) => (begin = resolve));
  const onText = (delta) => {
    begin();
    // Se a pessoa fechou a tela a escrita falha, mas a resposta segue até o fim para o gasto entrar na conta.
    writer.write(encoder.encode(delta)).catch(() => undefined);
  };
  const work = (async () => {
    try {
      const usage = await (mock ? explainMock(ask, onText) : explain(ask, onText, undefined, env.ANTHROPIC_API_KEY));
      await env.DB.prepare('UPDATE coach_usage SET input = input + ?, output = output + ?, usd = usd + ? WHERE day = ? AND who = ?')
        .bind(usage.input_tokens ?? 0, usage.output_tokens ?? 0, costOf(usage), day, who)
        .run();
    } catch (error) {
      console.error('treinador:', error?.status ?? '', error?.message ?? error);
      throw error;
    } finally {
      writer.close().catch(() => undefined);
    }
  })();
  ctx.waitUntil(work.catch(() => undefined));
  try {
    await Promise.race([started, work]);
  } catch (error) {
    await env.DB.prepare('UPDATE coach_usage SET requests = requests - 1 WHERE day = ? AND who = ?').bind(day, who).run();
    if (isAuthError(error)) throw new HttpError(503, 'noKey');
    if (isApiError(error)) throw new HttpError(502, 'upstream');
    throw error;
  }
  return new Response(readable, { headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' } });
}

// ---------- rotas ----------

async function route(request, env, ctx) {
  const { pathname } = new URL(request.url);
  switch (`${request.method} ${pathname}`) {
    case 'GET /api/status': {
      const user = await userOf(request, env);
      const hosted = env.LOCAL !== '1';
      return json(200, {
        hosted,
        user: user?.name ?? null,
        coach: env.COACH_MOCK === '1' ? 'mock' : env.ANTHROPIC_API_KEY ? 'ready' : 'noKey',
        model: MODEL,
        ...(hosted && !user ? {} : { budget: await coachBudget(env, whoIs(user)) }),
      });
    }
    case 'POST /api/coach':
      return coach(request, env, ctx);
    case 'POST /api/register':
      return json(200, await register(request, env));
    case 'POST /api/login':
      return json(200, await login(request, env));
    case 'POST /api/logout': {
      const token = bearer(request);
      if (token) await env.DB.prepare('DELETE FROM sessions WHERE token = ?').bind(await sha(token)).run();
      return json(200, {});
    }
    case 'POST /api/sync':
      return sync(request, env);
    case 'GET /api/ranking':
      await requireUser(request, env);
      return json(200, { players: await ranking(env) });
    default:
      return json(404, { error: 'notFound' });
  }
}

export default {
  async fetch(request, env, ctx) {
    try {
      return await route(request, env, ctx);
    } catch (error) {
      if (error instanceof HttpError) return json(error.status, { error: error.code });
      console.error(error);
      return json(500, { error: 'server' });
    }
  },
};
