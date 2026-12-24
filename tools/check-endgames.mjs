// Confere os finais do treino com o motor: a posição é legal e o objetivo é alcançável.
import { Chess } from 'chess.js';
import { startEngine } from './lib/engine.mjs';
const { ENDGAMES } = await import('../src/train/endgames.ts');
const engine = await startEngine();

let bad = 0;
for (const e of ENDGAMES) {
  new Chess(e.fen);
  const { lines } = await engine.analyse(e.fen, { depth: 18 });
  const l = lines[0];
  const score = l.mate !== undefined ? (l.mate > 0 ? `mate em ${l.mate}` : `leva mate em ${-l.mate}`) : (l.cp / 100).toFixed(2);
  const ok = e.goal === 'draw' ? l.mate === undefined && l.cp > -150 : e.goal === 'mate' ? (l.mate !== undefined && l.mate > 0 && l.mate <= e.maxMoves) || (l.mate === undefined && l.cp > 150) : (l.mate !== undefined && l.mate > 0) || l.cp > 300;
  if (!ok) bad++;
  console.log(ok ? 'ok  ' : 'ERRO', e.id.padEnd(16), e.goal.padEnd(8), score, l.pv?.slice(0, 4).join(' '));
}

engine.quit();
console.log(bad ? `${bad} com problema` : 'todos conferem');
process.exit(bad ? 1 : 0);
