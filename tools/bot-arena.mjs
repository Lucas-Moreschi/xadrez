// Passo 4 da calibração: partidas automáticas entre dois bots, para medir a distância real entre eles.
// Uso: node tools/bot-arena.mjs <rating A> <rating B> [partidas]   (ratings na escala do blitz do Lichess)
// Acrescenta uma linha com o placar em tools/data/arena.jsonl, ou em outro arquivo da pasta com --saida=nome.jsonl.
import { appendFileSync, readFileSync } from 'node:fs';
import { Chess } from 'chess.js';
import { chesscomToLichess, decide, eloFor, lichessToChesscom, paramsFor, skillFor } from '../src/bots/brain.ts';
import { startEngine } from './lib/engine.mjs';

const [ratingA, ratingB] = [Number(process.argv[2]), Number(process.argv[3])];
const games = Number(process.argv[4] ?? 100);
// Longe o bastante para as regras do xadrez (50 lances, repetição) acabarem a partida antes. Quem não deu mate não ganhou.
const MAX_PLIES = 600;

const fit = JSON.parse(readFileSync(new URL('../src/bots/fit.json', import.meta.url), 'utf8')).rows;
const books = JSON.parse(readFileSync(new URL('./data/human-books.json', import.meta.url), 'utf8'));
const bookFor = (rating) => {
  const bands = Object.keys(books).map(Number);
  const band = bands.reduce((best, value) => (Math.abs(value + 100 - rating) < Math.abs(best + 100 - rating) ? value : best));
  return books[band];
};

const engine = await startEngine();

function bookMove(book, history) {
  const options = book[history.join(' ')];
  if (!options) return null;
  const total = Object.values(options).reduce((sum, n) => sum + n, 0);
  if (total < 5) return null;
  let roll = Math.random() * total;
  for (const [san, n] of Object.entries(options)) {
    roll -= n;
    if (roll < 0) return san;
  }
  return null;
}

async function play(white, black) {
  const chess = new Chess();
  const sides = { w: white, b: black };
  await engine.newGame();
  while (!chess.isGameOver() && chess.history().length < MAX_PLIES) {
    const side = sides[chess.turn()];
    const san = bookMove(side.book, chess.history());
    if (san) {
      try {
        chess.move(san);
        continue;
      } catch {
        // livro com lance impossível nesta ordem: segue para o motor
      }
    }
    const fen = chess.fen();
    const past = chess.history({ verbose: true });
    const choice = await decide(
      {
        fen,
        rating: side.rating,
        params: side.params,
        legal: chess.moves({ verbose: true }).map((move) => ({ uci: move.from + move.to + (move.promotion ?? ''), after: move.after })),
        history: [past[0]?.before ?? fen, ...past.map((move) => move.after)],
        random: Math.random,
      },
      async (depth, multipv) => (await engine.analyse(fen, { depth, multipv })).lines,
    );
    if (!choice) break;
    const { uci } = choice;
    chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
  }
  if (chess.isCheckmate()) return chess.turn() === 'w' ? 0 : 1;
  return 0.5;
}

// Com --escada os números são ratings do Chess.com e os bots jogam como no app, já com a escala aplicada.
const ladder = process.argv.includes('--escada');
const { scale } = JSON.parse(readFileSync(new URL('../src/bots/scale.json', import.meta.url), 'utf8'));
const make = (rating) =>
  ladder
    ? { rating, params: paramsFor(skillFor(chesscomToLichess(rating), scale), fit), book: bookFor(chesscomToLichess(rating)) }
    : { rating: lichessToChesscom(eloFor(rating, scale)), params: paramsFor(rating, fit), book: bookFor(rating) };
const a = make(ratingA);
const b = make(ratingB);
let score = 0;
let draws = 0;
const started = Date.now();
for (let i = 0; i < games; i++) {
  const aIsWhite = i % 2 === 0;
  const result = await play(aIsWhite ? a : b, aIsWhite ? b : a);
  const forA = aIsWhite ? result : 1 - result;
  score += forA;
  if (result === 0.5) draws += 1;
}
const share = score / games;
const clamped = Math.max(0.01, Math.min(0.99, share));
const elo = Math.round(-400 * Math.log10(1 / clamped - 1));
const line = { a: ratingA, b: ratingB, games, score, draws, share: +share.toFixed(3), elo, seconds: Math.round((Date.now() - started) / 1000) };
const output = process.argv.find((arg) => arg.startsWith('--saida='))?.slice(8) ?? (ladder ? 'ladder.jsonl' : 'arena.jsonl');
appendFileSync(new URL(`./data/${output}`, import.meta.url), JSON.stringify(line) + '\n');
console.log(JSON.stringify(line));
engine.quit();
process.exit(0);
