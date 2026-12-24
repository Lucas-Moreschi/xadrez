// Passo 2 da calibração dos bots: para cada posição da amostra humana, mede o que o motor "vê" de cada lance
// em cada profundidade rasa (1 a 8) e quanto o lance vale de verdade (profundidade 11).
// Uso: node tools/fit-bots.mjs <faixa> [quantas posições]. Grava tools/data/fit/<faixa>.json.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { Chess } from 'chess.js';
import { lineCp, startEngine, winPercent } from './lib/engine.mjs';

const band = process.argv[2];
const limit = Number(process.argv[3] ?? 600);
const DEEP = 11;
const SHALLOW = [1, 2, 3, 4, 5, 6, 7, 8];

const positions = JSON.parse(readFileSync(new URL('./data/human-positions.json', import.meta.url), 'utf8'))[band];
if (!positions) throw new Error(`faixa desconhecida: ${band}`);

const engine = await startEngine();
const out = [];
const started = Date.now();
for (const position of positions.slice(0, limit)) {
  const legal = new Chess(position.fen).moves().length;
  if (legal < 2) continue;
  const { byDepth } = await engine.analyse(position.fen, { depth: DEEP, multipv: Math.min(legal, 80) });
  const deep = byDepth.get(DEEP);
  if (!deep || deep.size < legal) continue; // busca interrompida (mate curto, por exemplo)
  const moves = [];
  for (const [move, line] of deep) {
    const shallow = SHALLOW.map((depth) => {
      const seen = byDepth.get(depth)?.get(move);
      return seen ? +winPercent(lineCp(seen)).toFixed(1) : null;
    });
    moves.push({ m: move, w: +winPercent(lineCp(line)).toFixed(1), s: shallow });
  }
  out.push({ phase: position.phase, clock: position.clock, played: position.played, moves });
}
engine.quit();
mkdirSync(new URL('./data/fit/', import.meta.url), { recursive: true });
writeFileSync(new URL(`./data/fit/${band}.json`, import.meta.url), JSON.stringify(out));
console.log(`${band}: ${out.length} posições em ${((Date.now() - started) / 1000).toFixed(0)} s`);
process.exit(0);
