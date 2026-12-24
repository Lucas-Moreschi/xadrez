// O servidor do Xadrez em Node: as mesmas rotas da Cloudflare (worker.mjs) sobre um banco SQLite local,
// mais os arquivos do app (pasta dist/), para hospedar tudo num lugar só.
//
// Sem INVITE_CODE: modo local. Só aceita conexões desta máquina e o treinador funciona sem login.
// Com INVITE_CODE: modo hospedado. Criar conta exige o código de convite e o treinador exige login.
import { createServer } from 'node:http';
import { scryptSync } from 'node:crypto';
import { existsSync, readFileSync, statSync, createReadStream } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { MODEL } from './coach.mjs';
import { openDatabase } from './sqlite.mjs';
import worker from './worker.mjs';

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
const HOSTED = Boolean(process.env.INVITE_CODE);
const HOST = process.env.HOST ?? (HOSTED ? '0.0.0.0' : '127.0.0.1');
const DAILY_LIMIT = process.env.COACH_DAILY_LIMIT ?? '40';
const MONTHLY_USD = process.env.COACH_MONTHLY_USD ?? '60';
const MOCK = process.env.COACH_MOCK === '1';
const ALLOW_ORIGIN = process.env.ALLOW_ORIGIN ?? '';
const DATA_DIR = path.resolve(process.env.DATA_DIR ?? path.join(here, 'data'));
const DIST = path.resolve(process.env.DIST_DIR ?? path.join(root, 'dist'));

/** O SDK também acha sozinho a credencial de `ant auth login`. */
const hasCredentials = Boolean(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN) || existsSync(path.join(process.env.XDG_CONFIG_HOME ?? path.join(homedir(), '.config'), 'anthropic'));

const env = {
  DB: openDatabase(DATA_DIR),
  LOCAL: HOSTED ? '' : '1',
  INVITE_CODE: process.env.INVITE_CODE,
  COACH_DAILY_LIMIT: DAILY_LIMIT,
  COACH_MONTHLY_USD: MONTHLY_USD,
  COACH_MOCK: process.env.COACH_MOCK,
  COACH_READY: hasCredentials ? '1' : '',
  ANTHROPIC_API_KEY: process.env.ANTHROPIC_API_KEY,
  ALLOW_ORIGIN,
  // Contas criadas antes de este servidor usar o mesmo código da Cloudflare.
  oldHash: (password, salt) => scryptSync(password, salt, 64).toString('hex'),
};

// ---------- rotas da API ----------

async function api(req, res) {
  const headers = new Headers();
  for (const [name, value] of Object.entries(req.headers)) if (typeof value === 'string') headers.set(name, value);
  // Na Cloudflare quem preenche isto é ela; aqui nunca vale o que o cliente mandou.
  headers.set('CF-Connecting-IP', req.socket.remoteAddress ?? '');
  const cors = ALLOW_ORIGIN ? { 'Access-Control-Allow-Origin': ALLOW_ORIGIN, 'Access-Control-Allow-Headers': 'Content-Type, Authorization', Vary: 'Origin' } : {};
  if (req.method === 'OPTIONS') return void res.writeHead(204, cors).end();
  const hasBody = req.method !== 'GET' && req.method !== 'HEAD';
  const request = new Request(`http://${req.headers.host ?? 'localhost'}${req.url}`, { method: req.method, headers, ...(hasBody ? { body: Readable.toWeb(req), duplex: 'half' } : {}) });
  const response = await worker.fetch(request, env, { waitUntil: () => undefined });
  res.writeHead(response.status, { ...Object.fromEntries(response.headers), ...cors, 'X-Accel-Buffering': 'no' });
  if (!response.body) return void res.end();
  // Quem fecha a tela no meio só para de receber; o pedido ao treinador segue até o fim, para o gasto ser contado.
  for await (const chunk of response.body) if (!res.destroyed) res.write(chunk);
  res.end();
}

// ---------- arquivos do app ----------

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.webmanifest': 'application/manifest+json', '.wasm': 'application/wasm',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8',
};

/** Os mesmos cabeçalhos que a Cloudflare manda (public/_headers), para o que funciona aqui funcionar lá. */
function readHeaders() {
  const file = path.join(DIST, '_headers');
  const rules = [];
  if (!existsSync(file)) return rules;
  for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const header = /^\s+([\w-]+):\s*(.+)$/.exec(line);
    if (header) rules.at(-1)?.headers.push([header[1], header[2]]);
    else if (line.startsWith('/')) rules.push({ start: line.trim().replace(/\*$/, ''), headers: [] });
  }
  return rules;
}
const RULES = readHeaders();

function send(res, status, code) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
  res.end(JSON.stringify({ error: code }));
}

function serveFile(req, res, pathname) {
  let relative;
  try {
    relative = decodeURIComponent(pathname);
  } catch {
    return send(res, 400, 'badPath');
  }
  const file = path.join(DIST, relative.endsWith('/') ? `${relative}index.html` : relative);
  if (file !== DIST && !file.startsWith(DIST + path.sep)) return send(res, 403, 'forbidden');
  if (relative === '/_headers' || !existsSync(file) || !statSync(file).isFile()) return send(res, 404, 'notFound');
  const hashed = /[.-][A-Za-z0-9_-]{8,}\.(js|css|woff2|wasm)$/.test(file);
  res.writeHead(200, {
    'Content-Type': MIME[path.extname(file)] ?? 'application/octet-stream',
    'X-Content-Type-Options': 'nosniff',
    ...Object.fromEntries(RULES.filter((rule) => relative.startsWith(rule.start)).flatMap((rule) => rule.headers)),
    'Cache-Control': hashed ? 'public, max-age=31536000, immutable' : 'no-cache',
  });
  if (req.method === 'HEAD') return void res.end();
  createReadStream(file).pipe(res);
}

const server = createServer((req, res) => {
  const { pathname } = new URL(req.url ?? '/', 'http://x');
  if (!pathname.startsWith('/api/')) {
    if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'method');
    return serveFile(req, res, pathname);
  }
  api(req, res).catch((error) => {
    console.error(error);
    if (res.headersSent) res.end();
    else send(res, 500, 'server');
  });
});

server.listen(PORT, HOST, () => {
  console.log(`Servidor do Xadrez em http://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${PORT}`);
  console.log(HOSTED ? 'Modo hospedado: contas com código de convite, treinador só para quem entrou.' : 'Modo local: só esta máquina, treinador sem login.');
  console.log(`Treinador: ${MOCK ? 'respostas de teste (COACH_MOCK=1)' : hasCredentials ? `${MODEL}, até ${DAILY_LIMIT} pedidos por pessoa por dia e US$ ${MONTHLY_USD} por mês` : 'sem credencial da API (use `ant auth login` ou defina ANTHROPIC_API_KEY)'}`);
});
