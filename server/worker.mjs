// O servidor do Xadrez: contas, sincronização, ranking e treinador, com banco SQLite (D1 na Cloudflare).
// Na Cloudflare os arquivos do app (dist/) são entregues direto; só /api/* e os áudios de /voz/* passam por aqui.
// Em Node, index.mjs roda este mesmo arquivo com um banco local.
//
// O plano grátis da Cloudflare dá 10 ms de processamento por pedido. Por isso a senha já chega derivada pelo navegador
// (src/account/api.ts) e quem junta o progresso é o banco, em SQL.
//
// LOCAL=1 (`npm run worker`, ou Node sem convite): sem código de convite e treinador sem login, só para esta máquina.
import { cleanRequest, costOf, END, estimateCost, explain, explainMock, isApiError, isAuthError, MODEL } from './coach.mjs';
import { slice } from './slice.mjs';

const MAX_BODY = 1_900_000; // o D1 aceita textos de até 2 MB
const MAX_VALUE = 400_000;
/** quanto cada conta pode guardar, em caracteres */
const MAX_ACCOUNT = 80_000_000;
/** registros por resposta: poucos, porque uma página de análises grandes estouraria o tempo de processamento */
const PAGE = 150;
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
/** sessão sem uso por este tempo deixa de valer */
const SESSION = 90 * DAY;
/** relógio do aparelho adiantado mais que isto: vale a hora do servidor */
const CLOCK_SLACK = 5 * MINUTE;

class HttpError extends Error {
  constructor(status, code) {
    super(code);
    this.status = status;
    this.code = code;
  }
}

const SAFE_HEADERS = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Strict-Transport-Security': 'max-age=2592000' };
const JSON_HEADERS = { 'Content-Type': 'application/json; charset=utf-8', ...SAFE_HEADERS };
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
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new HttpError(400, 'badJson');
  return { text, body };
}

const LOOPBACK = /^(localhost|127\.0\.0\.1|\[::1\]|.*\.localhost)$/;
const hostOf = (address) => {
  try {
    return new URL(address);
  } catch {
    return null;
  }
};

/** Outro site aberto no mesmo navegador não pode usar o servidor em nome da pessoa. */
function checkOrigin(request, env) {
  const url = new URL(request.url);
  if (env.LOCAL === '1' && !LOOPBACK.test(url.hostname)) throw new HttpError(403, 'forbidden');
  if (request.method === 'GET') return;
  const origin = request.headers.get('Origin');
  if (origin && origin !== env.ALLOW_ORIGIN) {
    const from = hostOf(origin);
    const allowed = from && (from.host === url.host || (env.LOCAL === '1' && LOOPBACK.test(from.hostname)));
    if (!allowed) throw new HttpError(403, 'forbidden');
  }
  const type = request.headers.get('Content-Type');
  if (type && !/^application\/json\b/i.test(type)) throw new HttpError(415, 'badType');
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

/** Contas antigas do servidor em Node guardavam a senha de outro jeito (`env.oldHash`, só lá). */
async function rightPassword(env, derived, user) {
  const given = isDerived(derived) ? derived : '';
  const salt = user?.salt ?? 'sem-usuario';
  const hash = env.oldHash && user?.hash.length === 128 ? env.oldHash(given, salt) : await hashPassword(given, salt);
  return same(hash, user?.hash ?? '0'.repeat(64)) && Boolean(user) && given !== '';
}

/** Código de recuperação: 20 letras e números sem os que se confundem (100 bits). O banco guarda só o resumo. */
const CODE_LETTERS = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const newCode = () => [...crypto.getRandomValues(new Uint8Array(20))].map((byte, i) => (i > 0 && i % 4 === 0 ? '-' : '') + CODE_LETTERS[byte % 32]).join('');
const hashCode = (code) => {
  const clean = String(code ?? '').toUpperCase().replace(/[^0-9A-Z]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');
  return clean.length === 20 ? sha(`recuperar:${clean}`) : null;
};

/** O endereço de quem pede. Em IPv6 uma casa tem bilhões de endereços: conta a rede (/64), não o aparelho. */
export function netOf(ip) {
  if (!ip.includes(':') || /^::ffff:/i.test(ip)) return ip;
  const [head, tail] = ip.toLowerCase().split('::');
  const left = head ? head.split(':') : [];
  const right = tail ? tail.split(':') : [];
  const groups = tail === undefined ? left : [...left, ...Array(Math.max(0, 8 - left.length - right.length)).fill('0'), ...right];
  return groups.slice(0, 4).map((group) => group.replace(/^0+(?=.)/, '')).join(':');
}
const netOfRequest = (request) => netOf(request.headers.get('CF-Connecting-IP') ?? '');

/** Conta uma tentativa e recusa quando passam de `max` dentro da janela. */
async function throttle(env, key, max = 8, window = 10 * MINUTE, code = 'tooManyAttempts') {
  const now = Date.now();
  const row = await env.DB.prepare(
    `INSERT INTO attempts (key, first, count) VALUES (?1, ?2, 1)
     ON CONFLICT (key) DO UPDATE SET count = CASE WHEN first < ?3 THEN 1 ELSE count + 1 END, first = CASE WHEN first < ?3 THEN ?2 ELSE first END
     RETURNING count`,
  ).bind(key, now, now - window).first();
  if (row.count > max) throw new HttpError(429, code);
}

/** A tentativa deu certo: não conta contra a pessoa. */
const forgive = (env, ...keys) => env.DB.batch(keys.map((key) => env.DB.prepare('UPDATE attempts SET count = MAX(0, count - 1) WHERE key = ?').bind(key)));

async function newSession(request, env, userId) {
  const token = random(32);
  const now = Date.now();
  await env.DB.batch([
    env.DB.prepare('INSERT INTO sessions (token, user_id, created, seen, net) VALUES (?, ?, ?, ?, ?)').bind(await sha(token), userId, now, now, await sha(netOfRequest(request))),
    env.DB.prepare('DELETE FROM sessions WHERE COALESCE(seen, created) < ?').bind(now - SESSION),
    env.DB.prepare('DELETE FROM attempts WHERE first < ?').bind(now - 60 * MINUTE),
  ]);
  return token;
}

const bearer = (request) => /^Bearer (.+)$/.exec(request.headers.get('Authorization') ?? '')?.[1];

async function userOf(request, env) {
  const token = bearer(request);
  if (!token) return null;
  const session = await sha(token);
  const now = Date.now();
  const user = await env.DB.prepare(
    `SELECT u.id, u.name, u.created, u.recovery IS NOT NULL AS recovery, COALESCE(s.seen, s.created) AS seen, s.net
     FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token = ? AND COALESCE(s.seen, s.created) >= ?`,
  ).bind(session, now - SESSION).first();
  // Quem usa o app não precisa entrar de novo: a validade recomeça a cada dia de uso. Sessões de antes de `net` ganham a rede aqui.
  if (user && (user.seen < now - DAY || !user.net)) {
    await env.DB.prepare('UPDATE sessions SET seen = ?, net = COALESCE(net, ?) WHERE token = ?').bind(now, await sha(netOfRequest(request)), session).run();
  }
  return user && { ...user, session };
}

async function requireUser(request, env) {
  const user = await userOf(request, env);
  if (!user) throw new HttpError(401, 'login');
  return user;
}

async function register(request, env) {
  const { body } = await readBody(request, 4000);
  await throttle(env, `reg:${netOfRequest(request)}`);
  const name = typeof body.name === 'string' ? body.name.trim() : '';
  if (!/^[\p{L}\p{N}_ .-]{2,24}$/u.test(name)) throw new HttpError(400, 'badName');
  if (!isDerived(body.password)) throw new HttpError(400, 'badPassword');
  // Sem código configurado ninguém cria conta: esquecer de configurar não pode abrir o app para todos.
  if (env.LOCAL !== '1') {
    // Convites errados de todos os lugares somados, para quem troca de endereço a cada chute.
    await throttle(env, 'invite', 100, 60 * MINUTE);
    if (!env.INVITE_CODE || !same(await sha(String(body.invite ?? '')), await sha(env.INVITE_CODE))) throw new HttpError(403, 'badInvite');
    await forgive(env, 'invite');
  }
  const salt = random(16);
  const recovery = newCode();
  const row = await env.DB.prepare('INSERT INTO users (name, key, salt, hash, created, recovery) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (key) DO NOTHING RETURNING id')
    .bind(name, nameKey(name), salt, await hashPassword(body.password, salt), Date.now(), await hashCode(recovery))
    .first();
  if (!row) throw new HttpError(409, 'nameTaken');
  // O número de uma conta apagada pode voltar a ser usado: nada que tenha sobrado dela passa para esta.
  await env.DB.prepare('DELETE FROM data WHERE user_id = ?').bind(row.id).run();
  return { name, token: await newSession(request, env, row.id), recovery };
}

async function login(request, env) {
  const { body } = await readBody(request, 4000);
  const key = typeof body.name === 'string' ? nameKey(body.name).slice(0, 60) : '';
  const net = netOfRequest(request);
  const [byNet, byName, byAccount] = [`login:${net}`, `login:${net}:${key}`, `account:${key}`];
  await throttle(env, byName);
  await throttle(env, byNet, 30);
  const user = await env.DB.prepare('SELECT id, name, salt, hash FROM users WHERE key = ?').bind(key).first();
  // Muitos erros na mesma conta, vindos de vários lugares. Quem já entrou desta rede não é barrado, e o código de
  // recuperação passa sempre: ninguém consegue trancar a conta de outra pessoa.
  const known = await env.DB.prepare('SELECT 1 AS yes FROM sessions WHERE user_id = ? AND net = ? LIMIT 1').bind(user?.id ?? -1, await sha(net)).first();
  if (!known) await throttle(env, byAccount, 50, 60 * MINUTE, 'accountBusy');
  if (!(await rightPassword(env, body.password, user))) throw new HttpError(401, 'badLogin');
  await forgive(env, byNet, byName, ...(known ? [] : [byAccount]));
  return { name: user.name, token: await newSession(request, env, user.id) };
}

/** Confere a senha de quem já entrou, antes de algo que não dá para desfazer. */
async function confirmPassword(env, user, password) {
  await throttle(env, `confirm:${user.id}`);
  const row = await env.DB.prepare('SELECT salt, hash FROM users WHERE id = ?').bind(user.id).first();
  if (!(await rightPassword(env, password, row))) throw new HttpError(403, 'badPasswordNow');
  await forgive(env, `confirm:${user.id}`);
}

const setPassword = async (env, id, password) => {
  const salt = random(16);
  return env.DB.prepare('UPDATE users SET salt = ?, hash = ? WHERE id = ?').bind(salt, await hashPassword(password, salt), id);
};
const closeOthers = (env, user) => env.DB.prepare('DELETE FROM sessions WHERE user_id = ? AND token <> ?').bind(user.id, user.session);

async function changePassword(request, env) {
  const user = await requireUser(request, env);
  const { body } = await readBody(request, 4000);
  if (!isDerived(body.next)) throw new HttpError(400, 'badPassword');
  await confirmPassword(env, user, body.password);
  await env.DB.batch([await setPassword(env, user.id, body.next), closeOthers(env, user)]);
  return {};
}

async function newRecovery(request, env) {
  const user = await requireUser(request, env);
  await confirmPassword(env, user, (await readBody(request, 4000)).body.password);
  const recovery = newCode();
  await env.DB.prepare('UPDATE users SET recovery = ? WHERE id = ?').bind(await hashCode(recovery), user.id).run();
  return { recovery };
}

/** Senha esquecida: o código vale uma vez, troca a senha, fecha as outras sessões e dá lugar a um código novo. */
async function recover(request, env) {
  const { body } = await readBody(request, 4000);
  await throttle(env, `recover:${netOfRequest(request)}`);
  if (!isDerived(body.password)) throw new HttpError(400, 'badPassword');
  const given = await hashCode(body.code);
  const recovery = newCode();
  const user =
    given &&
    (await env.DB.prepare('UPDATE users SET recovery = ? WHERE key = ? AND recovery = ? RETURNING id, name')
      .bind(await hashCode(recovery), typeof body.name === 'string' ? nameKey(body.name).slice(0, 60) : '', given)
      .first());
  if (!user) throw new HttpError(403, 'badCode');
  await env.DB.batch([await setPassword(env, user.id, body.password), env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(user.id)]);
  return { name: user.name, token: await newSession(request, env, user.id), recovery };
}

/** Apaga a conta e tudo o que é dela. O gasto do treinador continua na soma do mês, sem dizer de quem foi. */
async function deleteAccount(request, env) {
  const user = await requireUser(request, env);
  await confirmPassword(env, user, (await readBody(request, 4000)).body.password);
  const who = whoIs(user);
  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO coach_usage (day, who, requests, input, output, usd) SELECT day, 'apagada', requests, input, output, usd FROM coach_usage WHERE who = ?
       ON CONFLICT (day, who) DO UPDATE SET requests = requests + excluded.requests, input = input + excluded.input, output = output + excluded.output, usd = usd + excluded.usd`,
    ).bind(who),
    env.DB.prepare('DELETE FROM coach_usage WHERE who = ?').bind(who),
    env.DB.prepare('DELETE FROM data WHERE user_id = ?').bind(user.id),
    env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(user.id),
    env.DB.prepare('DELETE FROM users WHERE id = ?').bind(user.id),
  ]);
  return {};
}

// ---------- sincronização ----------

/** As mudanças do pedido, já separadas pelo banco. ?2 é o texto do pedido. */
const CHANGES = `(
  SELECT key AS n, value ->> '$.k' AS k, value -> '$.v' AS v, CAST(ROUND(value ->> '$.t') AS INTEGER) AS t, COALESCE(value ->> '$.del', 0) = 1 AS del
  FROM json_each(?2, '$.changes')
  WHERE type = 'object' AND json_type(value, '$.k') = 'text' AND json_type(value, '$.t') IN ('integer', 'real')
)`;

/**
 * Recebe as mudanças do aparelho e devolve as que ele ainda não viu, em páginas. Tudo numa transação só (batch).
 *
 * Um registro que mudou na conta depois de `since` não é trocado: o aparelho recebe a versão daqui, junta com a dele
 * e manda de novo. Assim dois aparelhos nunca apagam o progresso um do outro. `saved` diz o que a conta tem agora
 * igual ao que foi mandado; só isso o aparelho pode dar por enviado.
 *
 * Aparelhos com a versão antiga do app (sem `v: 2`) seguem a regra antiga: vale o horário mais recente.
 */
async function sync(request, env) {
  const user = await requireUser(request, env);
  const { text, body } = await readBody(request, MAX_BODY);
  const since = Number.isSafeInteger(body.since) && body.since > 0 ? body.since : 0;
  const changes = Array.isArray(body.changes) ? body.changes : [];
  const merging = body.v === 2;
  const now = Date.now();
  if (changes.length > 0) await checkSpace(env, user.id);
  const statements = [
    env.DB.prepare('SELECT k, v, t, del, seq FROM data WHERE user_id = ? AND seq > ? ORDER BY seq LIMIT ?').bind(user.id, since, PAGE + 1),
    env.DB.prepare('SELECT COALESCE(MAX(seq), 0) AS seq FROM data WHERE user_id = ?').bind(user.id),
  ];
  if (changes.length > 0) {
    statements.splice(
      1,
      0,
      env.DB.prepare(
        `INSERT INTO data (user_id, k, v, t, del, seq)
         SELECT ?1, c.k, CASE WHEN c.del THEN NULL ELSE COALESCE(c.v, 'null') END,
           CASE WHEN ?5 THEN MAX(MIN(c.t, ?4), COALESCE(d.t, 0) + 1) WHEN c.t > ?4 + ${CLOCK_SLACK} THEN ?4 ELSE c.t END, c.del,
           (SELECT COALESCE(MAX(seq), 0) FROM data WHERE user_id = ?1) + ROW_NUMBER() OVER (ORDER BY c.n)
         FROM ${CHANGES} c LEFT JOIN data d ON d.user_id = ?1 AND d.k = c.k
         WHERE length(c.k) <= 200 AND (c.del OR c.v IS NULL OR length(c.v) <= ${MAX_VALUE})
           AND (d.k IS NULL OR CASE WHEN ?5 THEN d.seq <= ?3 AND NOT (d.del = c.del AND (c.del OR d.v = COALESCE(c.v, 'null'))) ELSE d.t < c.t END)
         ON CONFLICT (user_id, k) DO UPDATE SET v = excluded.v, t = excluded.t, del = excluded.del, seq = excluded.seq WHERE ?5 OR excluded.t > data.t
         RETURNING k, COALESCE(length(v), 0) AS size`,
      ).bind(user.id, text, since, now, merging ? 1 : 0),
      env.DB.prepare(
        `SELECT DISTINCT c.k FROM ${CHANGES} c JOIN data d ON d.user_id = ?1 AND d.k = c.k
         WHERE d.del = c.del AND (c.del OR d.v = COALESCE(c.v, 'null'))`,
      ).bind(user.id, text),
    );
  }
  const results = await env.DB.batch(statements);
  const written = changes.length > 0 ? results[1].results : [];
  const saved = changes.length > 0 ? results[2].results.map((row) => row.k) : [];
  if (written.length > 0) {
    await env.DB.prepare('UPDATE users SET used = used + ? WHERE id = ?').bind(written.reduce((sum, row) => sum + row.size + row.k.length + 60, 0), user.id).run();
  }
  const seen = results[0].results;
  const more = seen.length > PAGE;
  const page = more ? seen.slice(0, PAGE) : seen;
  const known = new Set([...saved, ...(merging ? [] : written.map((row) => row.k))]);
  const cursor = more ? page[page.length - 1].seq : results[results.length - 1].results[0].seq;
  const head = JSON.stringify({ now, account: `${user.id}-${user.created}`, cursor, accepted: written.length, more, saved });
  // `v` já é JSON no banco: vai para a resposta como está, sem ler e escrever de novo.
  const rows = page.filter((row) => !known.has(row.k)).map((row) => `{"k":${JSON.stringify(row.k)},"t":${row.t},${row.del ? '"del":true' : `"v":${row.v}`}}`);
  return new Response(`${head.slice(0, -1)},"changes":[${rows.join(',')}]}`, { headers: JSON_HEADERS });
}

/** `used` só soma o que entra. Quando parece cheio, mede de verdade antes de recusar. */
async function checkSpace(env, id) {
  const limit = Number(env.ACCOUNT_LIMIT ?? MAX_ACCOUNT);
  if ((await env.DB.prepare('SELECT used FROM users WHERE id = ?').bind(id).first()).used < limit) return;
  const row = await env.DB.prepare(
    'UPDATE users SET used = (SELECT COALESCE(SUM(COALESCE(length(v), 0) + length(k) + 60), 0) FROM data WHERE user_id = ?1) WHERE id = ?1 RETURNING used',
  ).bind(id).first();
  if (row.used >= limit) throw new HttpError(413, 'full');
}

/** O que cada aparelho manda não é de confiança: só entra número dentro da faixa; o resto fica em branco. */
const inRange = (value, max) => (typeof value === 'number' && value >= 0 && value <= max ? Math.round(value) : null);
const rating = (r, n) => (inRange(r, 4000) !== null && inRange(n, 1e7) ? { r: inRange(r, 4000), n: inRange(n, 1e7) } : null);

async function ranking(env) {
  const bots = ['bullet', 'blitz', 'rapid', 'classical'];
  const { results } = await env.DB.prepare(
    `SELECT u.name, p.v ->> '$.puzzle.r' AS puzzle_r, p.v ->> '$.puzzle.n' AS puzzle_n,
       ${bots.map((rhythm) => `p.v ->> '$.bots.${rhythm}.r' AS ${rhythm}_r, p.v ->> '$.bots.${rhythm}.n' AS ${rhythm}_n`).join(', ')},
       p.v ->> '$.streak.days' AS streak,
       (SELECT COUNT(*) FROM data l WHERE l.user_id = u.id AND l.k >= 'lesson:' AND l.k < 'lesson;' AND l.del = 0 AND l.v ->> '$.done' = 1) AS lessons
     FROM users u LEFT JOIN data p ON p.user_id = u.id AND p.k = 'profile:me' AND p.del = 0
     WHERE COALESCE(json_type(p.v, '$.ranking'), '') <> 'false' ORDER BY u.id`,
  ).all();
  return results.map((row) => ({
    name: row.name,
    puzzle: rating(row.puzzle_r, row.puzzle_n),
    bots: Object.fromEntries(bots.map((rhythm) => [rhythm, rating(row[`${rhythm}_r`], row[`${rhythm}_n`])])),
    streak: inRange(row.streak, 36_500) ?? 0,
    lessons: inRange(row.lessons, 1000) ?? 0,
  }));
}

// ---------- treinador ----------

const today = () => new Date().toISOString().slice(0, 10);
const dailyLimit = (env) => Number(env.COACH_DAILY_LIMIT ?? 40);
const monthlyUsd = (env) => Number(env.COACH_MONTHLY_USD ?? 60);
const whoIs = (user) => (user ? `u${user.id}` : 'local');
const coachReady = (env) => Boolean(env.ANTHROPIC_API_KEY) || env.COACH_READY === '1';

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
  if (!mock && !coachReady(env)) throw new HttpError(503, 'noKey');

  // Reserva o pedido e o maior gasto possível antes de chamar a API, numa instrução só: pedidos ao mesmo tempo não
  // passam dos limites. O gasto de verdade substitui a reserva no fim; se nunca se souber dele, a reserva fica.
  const day = today();
  const reserve = mock ? 0 : estimateCost(ask);
  const slot = await env.DB.prepare(
    `INSERT INTO coach_usage (day, who, requests, usd)
     SELECT ?1, ?2, 1, ?3 WHERE ?4 > 0 AND (SELECT COALESCE(SUM(usd), 0) FROM coach_usage WHERE day >= ?5) + ?3 <= ?6
     ON CONFLICT (day, who) DO UPDATE SET requests = requests + 1, usd = usd + excluded.usd WHERE requests < ?4 RETURNING requests`,
  ).bind(day, who, reserve, dailyLimit(env), `${day.slice(0, 7)}-01`, monthlyUsd(env)).first();
  if (!slot) {
    const { usedToday } = await coachBudget(env, who);
    throw new HttpError(429, usedToday >= dailyLimit(env) ? 'daily' : 'budget');
  }

  const { readable, writable } = new TransformStream();
  const writer = writable.getWriter();
  const encoder = new TextEncoder();
  let begin;
  const started = new Promise((resolve) => (begin = resolve));
  // Se a pessoa fechou a tela a escrita falha, mas a resposta segue até o fim para o gasto entrar na conta.
  const send = (text) => void writer.write(encoder.encode(text)).catch(() => undefined);
  let wrote = false;
  const onText = (delta) => {
    wrote = true;
    begin();
    send(delta);
  };
  const work = (async () => {
    try {
      const { usage, end } = await (mock ? explainMock(ask, onText) : explain(ask, onText, env.ANTHROPIC_API_KEY));
      await env.DB.prepare('UPDATE coach_usage SET input = input + ?, output = output + ?, usd = MAX(0, usd + ?) WHERE day = ? AND who = ?')
        .bind(usage.input_tokens ?? 0, usage.output_tokens ?? 0, costOf(usage) - reserve, day, who)
        .run();
      // Sem a marca de fim o app sabe que a resposta foi cortada e não a guarda.
      if (end) send(END[end]);
    } catch (error) {
      console.error('treinador:', error?.status ?? '', error?.message ?? error);
      // Nem começou: devolve o pedido e a reserva.
      if (!wrote) await env.DB.prepare('UPDATE coach_usage SET requests = requests - 1, usd = MAX(0, usd - ?) WHERE day = ? AND who = ?').bind(reserve, day, who).run();
      throw error;
    } finally {
      writer.close().catch(() => undefined);
    }
  })();
  ctx.waitUntil(work.catch(() => undefined));
  try {
    await Promise.race([started, work]);
  } catch (error) {
    if (isAuthError(error)) throw new HttpError(503, 'noKey');
    if (isApiError(error)) throw new HttpError(502, 'upstream');
    throw error;
  }
  return new Response(readable, { headers: { 'Content-Type': 'text/plain; charset=utf-8', ...SAFE_HEADERS } });
}

// ---------- rotas ----------

/** Os áudios da narração, em pedaços quando o tocador pede. */
async function voice(request, env) {
  if (request.method !== 'GET' && request.method !== 'HEAD') return json(405, { error: 'method' });
  const headers = new Headers(request.headers);
  headers.delete('Range');
  return slice(await env.ASSETS.fetch(new Request(request.url, { method: request.method, headers })), request.method === 'GET' ? request.headers.get('Range') : null);
}

async function route(request, env, ctx) {
  const { pathname } = new URL(request.url);
  if (env.ASSETS && pathname.startsWith('/voz/')) return voice(request, env);
  checkOrigin(request, env);
  switch (`${request.method} ${pathname}`) {
    case 'GET /api/status': {
      const user = await userOf(request, env);
      const hosted = env.LOCAL !== '1';
      const devices = user && (await env.DB.prepare('SELECT COUNT(*) AS n FROM sessions WHERE user_id = ? AND COALESCE(seen, created) >= ?').bind(user.id, Date.now() - SESSION).first());
      return json(200, {
        hosted,
        user: user?.name ?? null,
        coach: env.COACH_MOCK === '1' ? 'mock' : coachReady(env) ? 'ready' : 'noKey',
        model: MODEL,
        ...(user ? { recovery: Boolean(user.recovery), devices: devices.n } : {}),
        ...(hosted && !user ? {} : { budget: await coachBudget(env, whoIs(user)) }),
      });
    }
    case 'POST /api/coach':
      return coach(request, env, ctx);
    case 'POST /api/register':
      return json(200, await register(request, env));
    case 'POST /api/login':
      return json(200, await login(request, env));
    case 'POST /api/recover':
      return json(200, await recover(request, env));
    case 'POST /api/password':
      return json(200, await changePassword(request, env));
    case 'POST /api/recovery':
      return json(200, await newRecovery(request, env));
    case 'POST /api/delete-account':
      return json(200, await deleteAccount(request, env));
    case 'POST /api/logout': {
      const token = bearer(request);
      if (token) await env.DB.prepare('DELETE FROM sessions WHERE token = ?').bind(await sha(token)).run();
      return json(200, {});
    }
    case 'POST /api/logout-others':
      await closeOthers(env, await requireUser(request, env)).run();
      return json(200, {});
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
