// Transforma os resultados do torneio entre bots (tools/data/arena.jsonl) numa escala de força.
// Uso: node tools/fit-ladder.mjs [arquivo de tools/data] [--conferir]   -> grava src/bots/scale.json (--conferir só mostra)
//
// "ajuste" é o número que escolhe os parâmetros do bot (a faixa do Lichess cujos erros ele imita).
// "elo" é quanto aquele bot vale de verdade contra os outros. A âncora é a faixa 900 do Lichess
// (cerca de 500 no Chess.com): ali o bot erra como as pessoas medidas, e as distâncias saem do torneio.
import { readFileSync, writeFileSync } from 'node:fs';

const ANCHOR = 900;
const file = process.argv.slice(2).find((arg) => !arg.startsWith('--')) ?? 'arena.jsonl';
// O mesmo par pode ter jogado em várias rodadas: soma tudo.
const pairs = new Map();
for (const line of readFileSync(new URL(`./data/${file}`, import.meta.url), 'utf8').trim().split('\n')) {
  const { a, b, games, score } = JSON.parse(line);
  const pair = pairs.get(`${a} ${b}`) ?? { a, b, games: 0, score: 0 };
  pairs.set(`${a} ${b}`, { a, b, games: pair.games + games, score: pair.score + score });
}
const rows = [...pairs.values()].sort((x, y) => x.a - y.a || x.b - y.b);
const skills = [...new Set(rows.flatMap((row) => [row.a, row.b]))].sort((x, y) => x - y);
const index = new Map(skills.map((skill, i) => [skill, i]));
const elo = skills.map((skill) => skill * 0.6);

// Máxima verossimilhança (Bradley-Terry), com uma suavização leve que puxa inclinações vizinhas para perto uma da outra.
const SMOOTH = 0.00002;
const expected = (d) => 1 / (1 + 10 ** (-d / 400));
for (let step = 0; step < 60000; step++) {
  const grad = elo.map(() => 0);
  for (const { a, b, games, score } of rows) {
    const i = index.get(a);
    const j = index.get(b);
    const g = ((score - games * expected(elo[i] - elo[j])) * Math.LN10) / 400;
    grad[i] += g;
    grad[j] -= g;
  }
  for (let i = 1; i < skills.length - 1; i++) {
    const left = (elo[i] - elo[i - 1]) / (skills[i] - skills[i - 1]);
    const right = (elo[i + 1] - elo[i]) / (skills[i + 1] - skills[i]);
    const bend = (right - left) * SMOOTH * 200 * 200;
    grad[i] += bend * (1 / (skills[i + 1] - skills[i]) + 1 / (skills[i] - skills[i - 1]));
    grad[i - 1] -= bend / (skills[i] - skills[i - 1]);
    grad[i + 1] -= bend / (skills[i + 1] - skills[i]);
  }
  for (let i = 0; i < elo.length; i++) elo[i] += grad[i] * 150;
}
const base = elo[index.get(ANCHOR)];
const scale = skills.map((skill, i) => ({ skill, elo: Math.round(elo[i] - base + ANCHOR) }));
for (let i = 1; i < scale.length; i++) scale[i].elo = Math.max(scale[i].elo, scale[i - 1].elo + 10);

console.log('ajuste -> elo');
for (const row of scale) console.log(String(row.skill).padStart(6), String(row.elo).padStart(6));
console.log('\npares: medido x escala');
for (const { a, b, games, score } of rows) {
  const e = expected(scale[index.get(a)].elo - scale[index.get(b)].elo);
  console.log(`${a} x ${b}`.padEnd(13), `${games} partidas`, `medido ${((score / games) * 100).toFixed(0)}%`, `escala ${(e * 100).toFixed(0)}%`, `(${score})`);
}
if (!process.argv.includes('--conferir')) writeFileSync(new URL('../src/bots/scale.json', import.meta.url), `${JSON.stringify({ note: 'Gerado por tools/fit-ladder.mjs a partir do torneio entre bots. Não editar à mão.', anchor: ANCHOR, games: rows.reduce((sum, row) => sum + row.games, 0), scale }, null, 1)}\n`);
