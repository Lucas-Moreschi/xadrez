// Confere com o motor as posições de "Jogue a posição": as de converter estão ganhas, as de plano estão equilibradas.
import { Chess } from 'chess.js';
import { lineCp, startEngine } from './lib/engine.mjs';
const { POSITIONS } = await import('../src/train/positions.ts');
const engine = await startEngine();

let bad = 0;
for (const p of POSITIONS) {
  const chess = new Chess(p.fen);
  const { lines } = await engine.analyse(p.fen, { depth: Number(process.argv[2] ?? 18) });
  const cp = lineCp(lines[0]);
  const ok = p.goal === 'convert' ? cp >= 350 : Math.abs(cp) <= 100;
  if (!ok) bad++;
  console.log(ok ? 'ok  ' : 'ERRO', p.id.padEnd(22), p.goal.padEnd(8), (cp / 100).toFixed(2), chess.move(lines[0].move).san);
}
console.log(bad ? `${bad} com problema` : 'todas conferem');
process.exit(bad ? 1 : 0);
