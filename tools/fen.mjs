// Mostra uma posição para quem está escrevendo lições: tabuleiro, lances legais e o que o motor acha.
//
// Uso: node tools/fen.mjs "<fen>" [lances em SAN para jogar antes]
//      node tools/fen.mjs "<fen>" --depth 18 --lines 5
import { Chess } from 'chess.js';
import { startEngine } from './lib/engine.mjs';

const args = process.argv.slice(2);
const option = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  if (i < 0) return fallback;
  const value = Number(args[i + 1]);
  args.splice(i, 2);
  return value;
};
const depth = option('depth', 16);
const count = option('lines', 4);
const [fen, ...moves] = args;
if (!fen) {
  console.error('Uso: node tools/fen.mjs "<fen>" [lances SAN] [--depth 16] [--lines 4]');
  process.exit(2);
}

let chess;
try {
  chess = new Chess(fen);
} catch (error) {
  console.error(`FEN inválido: ${error.message}`);
  process.exit(1);
}
for (const san of moves) {
  try {
    chess.move(san);
  } catch {
    console.error(`"${san}" não é legal em ${chess.fen()}\nLegais: ${chess.moves().join(' ')}`);
    process.exit(1);
  }
}

console.log(chess.ascii());
console.log(`FEN: ${chess.fen()}`);
console.log(`Vez: ${chess.turn() === 'w' ? 'brancas' : 'pretas'}${chess.inCheck() ? ' (em xeque)' : ''}`);
if (chess.isCheckmate()) console.log('Xeque-mate.');
else if (chess.isStalemate()) console.log('Afogamento.');
else if (chess.isDraw()) console.log('Empate.');
const legal = chess.moves();
console.log(`Lances legais (${legal.length}): ${legal.join(' ')}`);

if (!chess.isGameOver()) {
  const engine = await startEngine();
  const { lines } = await engine.analyse(chess.fen(), { depth, multipv: Math.min(count, legal.length) });
  console.log(`Motor (profundidade ${depth}, do ponto de vista de quem joga):`);
  for (const line of lines) {
    const copy = new Chess(chess.fen());
    const san = [];
    for (const uci of line.pv.slice(0, 8)) {
      try {
        san.push(copy.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] }).san);
      } catch {
        break;
      }
    }
    const score = line.mate !== undefined ? `mate ${line.mate}` : (line.cp / 100).toFixed(2);
    console.log(`  ${score.padStart(8)}  ${san.join(' ')}`);
  }
  engine.quit();
}
process.exit(0);
