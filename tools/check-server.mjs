// Confere as rotas do servidor (Node ou Cloudflare) contra um banco de teste.
// Uso: node tools/check-server.mjs http://127.0.0.1:8790 CODIGO-DE-CONVITE
// Cria contas e dados: rode só contra um servidor local de teste.
const [base, invite] = process.argv.slice(2);
if (!/^http:\/\/(127\.0\.0\.1|localhost):/.test(base ?? '')) throw new Error('use só contra um servidor local');
let failed = 0;
const ok = (name, pass, extra = '') => {
  if (!pass) failed += 1;
  console.log(`${pass ? 'ok   ' : 'ERRO '} ${name}${pass ? '' : ` ${JSON.stringify(extra)}`}`);
};
const call = async (path, body, token) => {
  const res = await fetch(`${base}/api/${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
  });
  const text = await res.text();
  let data = text;
  try { data = JSON.parse(text); } catch { /* resposta em texto */ }
  return { status: res.status, data };
};
const tag = Date.now().toString(36);
const pass = 'ab'.repeat(32);
const name = `Zé ${tag}`;

let r = await call('status');
ok('status sem login não mostra gasto', r.status === 200 && r.data.hosted && !r.data.budget, r);
r = await call('register', { name, password: pass, invite: 'errado' });
ok('convite errado é recusado', r.status === 403 && r.data.error === 'badInvite', r);
r = await call('register', { name, password: pass, invite });
ok('cria conta', r.status === 200 && r.data.token, r);
const a = r.data.token;
r = await call('register', { name: name.toUpperCase(), password: pass, invite });
ok('nome repetido é recusado', r.status === 409, r);
r = await call('login', { name, password: 'cd'.repeat(32) });
ok('senha errada é recusada', r.status === 401 && r.data.error === 'badLogin', r);
r = await call('login', { name: ` ${name.toUpperCase()} `, password: pass });
ok('entra em outro aparelho', r.status === 200, r);
const b = r.data.token;
ok('ranking exige login', (await call('ranking')).status === 401);
ok('sync exige login', (await call('sync', { since: 0, changes: [] })).status === 401);
ok('treinador exige login', (await call('coach', { kind: 'move', facts: {} })).status === 401);

const profile = { name: 'Zé "aspas" ♞', puzzle: { r: 700, n: 5 }, bots: { blitz: { r: 650, n: 2 } }, streak: { days: 3 } };
const first = [
  { k: 'profile:me', t: 100, v: profile },
  { k: 'lesson:a', t: 101, v: { done: true, best: 0.9 } },
  { k: 'train:numero', t: 102, v: 42 },
  { k: 'train:texto', t: 103, v: "it's; DROP TABLE users" },
  { k: 'train:nulo', t: 104, v: null },
  { k: 'train:falso', t: 105, v: false },
  { k: 'train:quebrado', t: 106.4, v: [1, { x: [] }] },
  { t: 1, v: 1 }, null, 7, { k: 'ruim', t: 'x', v: 1 },
];
r = await call('sync', { since: 0, changes: first }, a);
ok('envia e ignora itens malformados', r.data.accepted === 7 && r.data.changes.length === 0, r);
r = await call('sync', { since: 0, changes: [] }, b);
const got = Object.fromEntries((r.data.changes ?? []).map((c) => [c.k, c.v]));
ok('outro aparelho recebe igual', first.slice(0, 7).every((c) => JSON.stringify(got[c.k]) === JSON.stringify(c.v)), r);
const cursor = r.data.cursor;
r = await call('sync', { since: cursor, changes: [{ k: 'train:numero', t: 50, v: 1 }, { k: 'lesson:a', t: 200, del: true }] }, b);
ok('mudança antiga perde, apagar vale', r.data.accepted === 1, r);
r = await call('sync', { since: cursor, changes: [] }, a);
ok('apagado chega ao outro aparelho', r.data.changes.length === 1 && r.data.changes[0].del === true, r);
r = await call('sync', { since: 0, changes: [] }, a);
ok('valor novo não foi trocado pelo antigo', r.data.changes.find((c) => c.k === 'train:numero')?.v === 42, r);
r = await call('sync', { since: 0, changes: [{ k: 'dup', t: 1, v: 1 }, { k: 'dup', t: 2, v: 2 }, { k: 'grande', t: 1, v: 'x'.repeat(400_001) }] }, a);
r = await call('sync', { since: 0, changes: [] }, b);
ok('repetido fica com o mais novo e gigante é recusado', r.data.changes.find((c) => c.k === 'dup')?.v === 2 && !r.data.changes.some((c) => c.k === 'grande'), r.data.cursor);
ok('JSON quebrado dá 400', (await call('sync', '{oi', a)).status === 400);

// muita coisa de uma vez, em páginas
const many = Array.from({ length: 1300 }, (_, i) => ({ k: `train:p${i}`, t: 1000 + i, v: { i, pgn: '1. e4 e5 2. Nf3 '.repeat(20) } }));
for (let i = 0; i < many.length; i += 400) await call('sync', { since: 1e9, changes: many.slice(i, i + 400) }, a);
const seen = new Set();
let since = 0;
let pages = 0;
do {
  r = await call('sync', { since, changes: [] }, b);
  for (const c of r.data.changes) seen.add(c.k);
  since = r.data.cursor;
  pages += 1;
} while (r.data.more && pages < 20);
ok(`baixa tudo em ${pages} página(s)`, many.every((c) => seen.has(c.k)), seen.size);

r = await call('ranking', undefined, a);
const me = r.data.players?.find((p) => p.name === name);
ok('ranking', me?.puzzle?.r === 700 && me.bots.blitz.r === 650 && me.streak === 3 && me.lessons === 0, r);
r = await call('register', { name: `Ana ${tag}`, password: pass, invite });
const other = await call('sync', { since: 0, changes: [] }, r.data.token);
ok('uma conta não vê os dados da outra', other.data.changes?.length === 0, other);

r = await call('coach', { kind: 'move', lang: 'pt', facts: { played: 'e4', best: 'd4' } }, a);
ok('treinador (resposta de teste)', r.status === 200 && String(r.data).includes('[e4]'), r);
r = await call('status', undefined, a);
ok('pedido ao treinador foi contado', r.data.budget?.usedToday === 1, r);
await call('logout', {}, b);
ok('sair invalida a sessão', (await call('ranking', undefined, b)).status === 401);
for (let i = 0; i < 9; i++) r = await call('login', { name: `x${tag}`, password: 'errada-errada' });
ok('trava depois de muitas tentativas', r.status === 429, r);
console.log(failed ? `${failed} erro(s)` : 'tudo certo');
process.exitCode = failed ? 1 : 0;
