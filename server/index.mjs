// Servidor pequeno do Xadrez: treinador com IA (a chave da API fica aqui), contas, sincronização e ranking.
// Também serve o app pronto (pasta dist/), para hospedar tudo num lugar só.
//
// Sem INVITE_CODE: modo local. Só aceita conexões desta máquina e o treinador funciona sem login.
// Com INVITE_CODE: modo hospedado. Criar conta exige o código de convite e o treinador exige login.
import { createServer } from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { createHash, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, statSync, createReadStream } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { cleanRequest, costOf, explain, explainMock, isApiError, isAuthError, MODEL } from './coach.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');

// Variáveis de um arquivo .env ao lado do projeto (opcional), sem sobrescrever as que já existem.
const envFile = path.join(root, '.env');
if (existsSync(envFile)) {
  for (const line of readFileSync(envFile, 'utf8').split(/\r?\n/)) {
    const match = /^\s*([A-Z_][A-Z0-9_]*)\s*=\s*(.*?)\s*$/.exec(line);
    if (match && process.env[match[1]] === undefined) process.env[match[1]] = match[2].replace(/^(['"])(.*)\1$/, '$2');
  }
}

const PORT = Number(process.env.PORT ?? 8787);
const INVITE = process.env.INVITE_CODE ?? '';
const HOSTED = INVITE !== '';
const HOST = process.env.HOST ?? (HOSTED ? '0.0.0.0' : '127.0.0.1');
const DAILY_LIMIT = Number(process.env.COACH_DAILY_LIMIT ?? 40);
const MONTHLY_USD = Number(process.env.COACH_MONTHLY_USD ?? 60);
const MOCK = process.env.COACH_MOCK === '1';
const ALLOW_ORIGIN = process.env.ALLOW_ORIGIN ?? '';
const DATA_DIR = path.resolve(process.env.DATA_DIR ?? path.join(here, 'data'));
const DIST = path.join(root, 'dist');

mkdirSync(DATA_DIR, { recursive: true });
const db = new DatabaseSync(path.join(DATA_DIR, 'xadrez.db'));
db.exec(`
  PRAGMA journal_mode = WAL;
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY, name TEXT NOT NULL, key TEXT NOT NULL UNIQUE, salt TEXT NOT NULL, hash TEXT NOT NULL, created INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, user_id INTEGER NOT NULL, created INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS data (
    user_id INTEGER NOT NULL, k TEXT NOT NULL, v TEXT, t INTEGER NOT NULL, del INTEGER NOT NULL DEFAULT 0, seq INTEGER NOT NULL,
    PRIMARY KEY (user_id, k)
  );
  CREATE INDEX IF NOT EXISTS data_seq ON data (user_id, seq);
  CREATE TABLE IF NOT EXISTS coach_usage (
    day TEXT NOT NULL, who TEXT NOT NULL, requests INTEGER NOT NULL DEFAULT 0,
    input INTEGER NOT NULL DEFAULT 0, output INTEGER NOT NULL DEFAULT 0, usd REAL NOT NULL DEFAULT 0,
    PRIMARY KEY (day, who)
  );
`);

const hasCredentials = () =>
  Boolean(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN) ||
  existsSync(path.join(process.env.XDG_CONFIG_HOME ?? path.join(homedir(), '.config'), 'anthropic'));

// ---------- utilidades HTTP ----------

class HttpError extends Error {
  constructor(status, code) {
    super(code);
    this.status = status;
    this.code = code;
  }
}

function send(res, status, body) {
  const text = JSON.stringify(body);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(text);
}

async function readJson(req, limit) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw new HttpError(413, 'tooLarge');
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
  } catch {
    throw new HttpError(400, 'badJson');
  }
}

// ---------- contas ----------

const sha = (text) => createHash('sha256').update(text).digest('hex');
const nameKey = (name) => name.trim().toLowerCase();
const hashPassword = (password, salt) => scryptSync(password, salt, 64).toString('hex');

/** Tentativas de login por nome+endereço, para travar quem fica chutando senha. */
const attempts = new Map();
function throttle(key) {
  const now = Date.now();
  const entry = attempts.get(key);
  if (!entry || now - entry.first > 10 * 60_000) {
    attempts.set(key, { first: now, count: 1 });
    return;
  }
  if (++entry.count > 8) throw new HttpError(429, 'tooManyAttempts');
}

function newSession(userId) {
  const token = randomBytes(32).toString('base64url');
  db.prepare('INSERT INTO sessions (token, user_id, created) VALUES (?, ?, ?)').run(sha(token), userId, Date.now());
  return token;
}

function userOf(req) {
  const header = req.headers.authorization ?? '';
  if (!header.startsWith('Bearer ')) return null;
  const row = db
    .prepare('SELECT u.id, u.name FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token = ?')
    .get(sha(header.slice(7)));
  return row ?? null;
}

function requireUser(req) {
  const user = userOf(req);
  if (!user) throw new HttpError(401, 'login');
  return user;
}

function register(body, ip) {
  throttle(`reg:${ip}`);
  const name = typeof body.name === 'string' ? body.name.trim() : '';
  const password = typeof body.password === 'string' ? body.password : '';
  if (!/^[\p{L}\p{N}_ .-]{2,24}$/u.test(name)) throw new HttpError(400, 'badName');
  if (password.length < 8 || password.length > 200) throw new HttpError(400, 'badPassword');
  if (HOSTED) {
    const given = Buffer.from(sha(String(body.invite ?? '')));
    if (!timingSafeEqual(given, Buffer.from(sha(INVITE)))) throw new HttpError(403, 'badInvite');
  }
  if (db.prepare('SELECT 1 FROM users WHERE key = ?').get(nameKey(name))) throw new HttpError(409, 'nameTaken');
  const salt = randomBytes(16).toString('hex');
  const result = db
    .prepare('INSERT INTO users (name, key, salt, hash, created) VALUES (?, ?, ?, ?, ?)')
    .run(name, nameKey(name), salt, hashPassword(password, salt), Date.now());
  return { name, token: newSession(Number(result.lastInsertRowid)) };
}

function login(body, ip) {
  const name = typeof body.name === 'string' ? body.name : '';
  const password = typeof body.password === 'string' ? body.password : '';
  throttle(`login:${ip}:${nameKey(name)}`);
  const user = db.prepare('SELECT id, name, salt, hash FROM users WHERE key = ?').get(nameKey(name));
  // Mesmo trabalho com ou sem usuário, para o tempo de resposta não revelar quais nomes existem.
  const expected = Buffer.from(user?.hash ?? '0'.repeat(128), 'hex');
  const given = Buffer.from(hashPassword(password, user?.salt ?? 'sem-usuario'), 'hex');
  if (!timingSafeEqual(given, expected) || !user) throw new HttpError(401, 'badLogin');
  return { name: user.name, token: newSession(user.id) };
}

// ---------- sincronização ----------

/**
 * Recebe as mudanças do aparelho e devolve as que ele ainda não viu.
 * Em conflito vale a mudança com o horário mais recente.
 */
function sync(user, body) {
  const since = Number.isFinite(body.since) ? body.since : 0;
  const incoming = Array.isArray(body.changes) ? body.changes : [];
  if (incoming.length > 5000) throw new HttpError(413, 'tooLarge');
  const current = db.prepare('SELECT t FROM data WHERE user_id = ? AND k = ?');
  const upsert = db.prepare(
    `INSERT INTO data (user_id, k, v, t, del, seq) VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT (user_id, k) DO UPDATE SET v = excluded.v, t = excluded.t, del = excluded.del, seq = excluded.seq`,
  );
  db.exec('BEGIN');
  try {
    let seq = db.prepare('SELECT COALESCE(MAX(seq), 0) AS seq FROM data WHERE user_id = ?').get(user.id).seq;
    const before = seq;
    // O que o aparelho ainda não viu, lido antes de gravar o que ele mesmo mandou.
    const rows = db.prepare('SELECT k, v, t, del FROM data WHERE user_id = ? AND seq > ? ORDER BY seq').all(user.id, since);
    const sent = new Set();
    for (const change of incoming) {
      if (!change || typeof change.k !== 'string' || change.k.length > 200 || !Number.isFinite(change.t)) continue;
      const existing = current.get(user.id, change.k);
      if (existing && existing.t >= change.t) continue;
      const value = change.del ? null : JSON.stringify(change.v ?? null);
      if (value && value.length > 400_000) continue;
      upsert.run(user.id, change.k, value, Math.round(change.t), change.del ? 1 : 0, ++seq);
      sent.add(change.k);
    }
    db.exec('COMMIT');
    return {
      cursor: seq,
      accepted: seq - before,
      changes: rows.filter((row) => !sent.has(row.k)).map((row) => ({ k: row.k, t: row.t, ...(row.del ? { del: true } : { v: JSON.parse(row.v) }) })),
    };
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

function ranking() {
  const users = db.prepare('SELECT id, name FROM users ORDER BY id').all();
  const profile = db.prepare("SELECT v FROM data WHERE user_id = ? AND k = 'profile:me' AND del = 0");
  const lessons = db.prepare("SELECT COUNT(*) AS n FROM data WHERE user_id = ? AND k LIKE 'lesson:%' AND del = 0");
  return users.map((user) => {
    let p = {};
    try {
      p = JSON.parse(profile.get(user.id)?.v ?? '{}') ?? {};
    } catch {
      p = {};
    }
    return {
      name: user.name,
      puzzle: p.puzzle ?? null,
      bots: p.bots ?? null,
      streak: p.streak?.days ?? 0,
      lessons: lessons.get(user.id).n,
    };
  });
}

// ---------- treinador ----------

const today = () => new Date().toISOString().slice(0, 10);

function coachBudget(who) {
  const day = today();
  const mine = db.prepare('SELECT requests FROM coach_usage WHERE day = ? AND who = ?').get(day, who)?.requests ?? 0;
  const month = db.prepare('SELECT COALESCE(SUM(usd), 0) AS usd FROM coach_usage WHERE day LIKE ?').get(`${day.slice(0, 7)}%`).usd;
  return { usedToday: mine, dailyLimit: DAILY_LIMIT, monthUsd: month, monthlyUsd: MONTHLY_USD };
}

function recordUsage(who, usage) {
  db.prepare(
    `INSERT INTO coach_usage (day, who, requests, input, output, usd) VALUES (?, ?, 1, ?, ?, ?)
     ON CONFLICT (day, who) DO UPDATE SET requests = requests + 1, input = input + excluded.input,
       output = output + excluded.output, usd = usd + excluded.usd`,
  ).run(today(), who, usage.input_tokens ?? 0, usage.output_tokens ?? 0, costOf(usage));
}

async function coach(req, res) {
  const user = userOf(req);
  if (HOSTED && !user) throw new HttpError(401, 'login');
  const who = user ? `u${user.id}` : 'local';
  const request = cleanRequest(await readJson(req, 64_000));
  if (!request) throw new HttpError(400, 'badRequest');
  if (!MOCK && !hasCredentials()) throw new HttpError(503, 'noKey');
  const budget = coachBudget(who);
  if (budget.usedToday >= DAILY_LIMIT) throw new HttpError(429, 'daily');
  if (budget.monthUsd >= MONTHLY_USD) throw new HttpError(429, 'budget');

  const controller = new AbortController();
  res.on('close', () => controller.abort());
  let started = false;
  const onText = (delta) => {
    if (!started) {
      started = true;
      res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', 'X-Accel-Buffering': 'no' });
    }
    res.write(delta);
  };
  try {
    const usage = await (MOCK ? explainMock(request, onText) : explain(request, onText, controller.signal));
    recordUsage(who, usage);
    res.end();
  } catch (error) {
    if (controller.signal.aborted) return void res.end();
    console.error('treinador:', error?.status ?? '', error?.message ?? error);
    if (started) return void res.end();
    if (isAuthError(error)) throw new HttpError(503, 'noKey');
    if (isApiError(error)) throw new HttpError(502, 'upstream');
    throw error;
  }
}

// ---------- arquivos do app ----------

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.webmanifest': 'application/manifest+json', '.wasm': 'application/wasm',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8',
};

function serveFile(req, res, pathname) {
  let relative;
  try {
    relative = decodeURIComponent(pathname);
  } catch {
    return send(res, 400, { error: 'badPath' });
  }
  const file = path.join(DIST, relative.endsWith('/') ? `${relative}index.html` : relative);
  if (file !== DIST && !file.startsWith(DIST + path.sep)) return send(res, 403, { error: 'forbidden' });
  if (!existsSync(file) || !statSync(file).isFile()) return send(res, 404, { error: 'notFound' });
  const hashed = /[.-][A-Za-z0-9_-]{8,}\.(js|css|woff2|wasm)$/.test(file);
  res.writeHead(200, {
    'Content-Type': MIME[path.extname(file)] ?? 'application/octet-stream',
    'Cache-Control': hashed ? 'public, max-age=31536000, immutable' : 'no-cache',
    'X-Content-Type-Options': 'nosniff',
  });
  if (req.method === 'HEAD') return void res.end();
  createReadStream(file).pipe(res);
}

// ---------- rotas ----------

async function route(req, res) {
  const url = new URL(req.url ?? '/', 'http://x');
  const ip = req.socket.remoteAddress ?? '';

  if (ALLOW_ORIGIN && url.pathname.startsWith('/api/')) {
    res.setHeader('Access-Control-Allow-Origin', ALLOW_ORIGIN);
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    res.setHeader('Vary', 'Origin');
    if (req.method === 'OPTIONS') return void res.writeHead(204).end();
  }

  if (!url.pathname.startsWith('/api/')) {
    if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, { error: 'method' });
    return serveFile(req, res, url.pathname);
  }

  const key = `${req.method} ${url.pathname}`;
  switch (key) {
    case 'GET /api/status': {
      const user = userOf(req);
      const who = user ? `u${user.id}` : 'local';
      return send(res, 200, {
        hosted: HOSTED,
        user: user?.name ?? null,
        coach: MOCK ? 'mock' : hasCredentials() ? 'ready' : 'noKey',
        model: MODEL,
        ...(HOSTED && !user ? {} : { budget: coachBudget(who) }),
      });
    }
    case 'POST /api/coach':
      return coach(req, res);
    case 'POST /api/register':
      return send(res, 200, register(await readJson(req, 4000), ip));
    case 'POST /api/login':
      return send(res, 200, login(await readJson(req, 4000), ip));
    case 'POST /api/logout': {
      const header = req.headers.authorization ?? '';
      if (header.startsWith('Bearer ')) db.prepare('DELETE FROM sessions WHERE token = ?').run(sha(header.slice(7)));
      return send(res, 200, {});
    }
    case 'POST /api/sync':
      return send(res, 200, sync(requireUser(req), await readJson(req, 8_000_000)));
    case 'GET /api/ranking':
      requireUser(req);
      return send(res, 200, { players: ranking() });
    default:
      return send(res, 404, { error: 'notFound' });
  }
}

const server = createServer((req, res) => {
  route(req, res).catch((error) => {
    if (res.headersSent) return void res.end();
    if (error instanceof HttpError) return send(res, error.status, { error: error.code });
    console.error(error);
    send(res, 500, { error: 'server' });
  });
});

server.listen(PORT, HOST, () => {
  console.log(`Servidor do Xadrez em http://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${PORT}`);
  console.log(HOSTED ? 'Modo hospedado: contas com código de convite, treinador só para quem entrou.' : 'Modo local: só esta máquina, treinador sem login.');
  console.log(`Treinador: ${MOCK ? 'respostas de teste (COACH_MOCK=1)' : hasCredentials() ? `${MODEL}, até ${DAILY_LIMIT} pedidos por pessoa por dia e US$ ${MONTHLY_USD} por mês` : 'sem credencial da API (defina ANTHROPIC_API_KEY)'}`);
});
