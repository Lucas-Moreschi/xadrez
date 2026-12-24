// Confere os repertórios com o motor: nenhum lance de quem estuda pode ser claramente pior que o melhor da posição.
// Uso: node tools/check-repertoires.mjs [profundidade] [id do repertório]
import { Chess } from 'chess.js';
import { lineCp, startEngine, winPercent } from './lib/engine.mjs';
const { REPERTOIRES } = await import('../src/train/repertoires.ts');
const engine = await startEngine();

const depth = Number(process.argv[2] ?? 18);
const only = process.argv[3];
/** pontos de chance de vitória que um lance de repertório pode custar */
const LIMIT = 5;
let bad = 0;
const seen = new Set();
for (const repertoire of REPERTOIRES.filter((item) => !only || item.id === only)) {
  for (const line of repertoire.lines) {
    const chess = new Chess();
    for (const san of line.moves.split(' ')) {
      const fen = chess.fen();
      const mine = chess.turn() === repertoire.side;
      const move = chess.move(san);
      const key = `${fen} ${san}`;
      if (!mine || seen.has(key)) continue;
      seen.add(key);
      const [best] = (await engine.analyse(fen, { depth })).lines;
      const uci = move.from + move.to + (move.promotion ?? '');
      if (best.move === uci) continue;
      const [own] = (await engine.analyse(fen, { depth, searchmoves: [uci] })).lines;
      const loss = winPercent(lineCp(best)) - winPercent(lineCp(own));
      if (loss < LIMIT) continue;
      bad++;
      const better = new Chess(fen).move(best.move).san;
      console.log(`${repertoire.id} | ${line.name.pt} | ${move.before.split(' ')[5]}. ${san} vale ${(lineCp(own) / 100).toFixed(2)}, ${better} vale ${(lineCp(best) / 100).toFixed(2)} (custa ${loss.toFixed(1)})`);
    }
  }
}
engine.quit();
console.log(bad ? `${bad} lances para rever` : 'todas as linhas conferem');
process.exit(bad ? 1 : 0);
