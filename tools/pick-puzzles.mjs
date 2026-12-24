// Lista posições do banco de problemas para usar em lições, das mais limpas (menos peças) às mais cheias.
// Uso: node tools/pick-puzzles.mjs <temas+juntos> <rating de> <até> <quantas> [mín. peças] [máx. lances do aluno] [sem,estes,temas]
import { readFileSync } from 'node:fs';
import { Chess } from 'chess.js';

const [themes, from, to, n, minPieces = 0, maxMoves = 2, without = ''] = process.argv.slice(2);
const want = themes.split('+');
const avoid = without.split(',').filter(Boolean);
const rows = [];
for (let band = Math.floor(from / 200) * 200; band <= to; band += 200) {
  for (const [, fen, moves, rating, tags] of JSON.parse(readFileSync(new URL(`../public/puzzles/b${band}.json`, import.meta.url), 'utf8'))) {
    const list = tags.split(' ');
    const line = moves.split(' ');
    if (rating < from || rating > to || !want.every((t) => list.includes(t)) || avoid.some((t) => list.includes(t))) continue;
    if (line.length / 2 > maxMoves) continue;
    const pieces = fen.split(' ')[0].replace(/[^a-z]/gi, '').length;
    if (pieces >= minPieces) rows.push({ fen, line, rating, list, pieces });
  }
}
rows.sort((a, b) => a.pieces - b.pieces);
for (const row of rows.slice(0, n)) {
  const chess = new Chess(row.fen);
  const play = (u) => chess.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }).san;
  const first = play(row.line[0]);
  const start = chess.fen();
  console.log(`${start} | (${first}) ${row.line.slice(1).map(play).join(' ')} | ${row.rating} ${row.list.filter((t) => !['short', 'oneMove', 'long', 'master', 'masterVsMaster', 'middlegame', 'endgame', 'opening', 'crushing', 'advantage'].includes(t)).join(',')}`);
}
