// "Molde humano" dos bots: mede como gente de cada faixa de rating joga blitz de verdade.
// Lê um pedaço do banco aberto de partidas do Lichess (CC0) direto da internet, sem guardar em disco.
// Aproveita as partidas que já vêm com a avaliação do Stockfish lance a lance ([%eval]) e o relógio ([%clk]).
// Uso: node tools/human-stats.mjs [limite em MB do arquivo compactado, padrão 900]
import { createWriteStream, mkdirSync, writeFileSync } from 'node:fs';
import { remoteLines } from './lib/pzstd.mjs';
import { Chess } from 'chess.js';

const LIMIT_MB = Number(process.argv[2] ?? 900);
const DATA = new URL('./data/', import.meta.url);
mkdirSync(DATA, { recursive: true });
const log = createWriteStream(new URL('human-stats.log', DATA));
const say = (text) => {
  log.write(`${new Date().toISOString()} ${text}\n`);
  console.log(text);
};

const BANDS = [600, 800, 1000, 1200, 1400, 1600, 1800, 2000, 2200, 2400];
const bandOf = (rating) => {
  if (rating < BANDS[0]) return null;
  let band = BANDS[0];
  for (const lo of BANDS) if (rating >= lo) band = lo;
  return band;
};
const EVAL_GAMES_PER_BAND = 2500; // jogadores-partida com avaliação por faixa
const POSITIONS_PER_BAND = 600; // posições guardadas para ajustar os bots
const BOOK_PLIES = 12;

/** Chance de vitória (0 a 100) de quem está com a avaliação `cp`, do ponto de vista das brancas. Fórmula do Lichess. */
const winPercent = (cp) => 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * cp)) - 1);
const evalToCp = (text) => {
  if (text.startsWith('#')) {
    const n = Number(text.slice(1));
    return n > 0 || Object.is(n, 0) ? 10000 - Math.abs(n) * 10 : -10000 + Math.abs(n) * 10;
  }
  return Math.round(Number(text) * 100);
};
const VALUE = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
function phaseOf(chess, ply) {
  let material = 0;
  for (const row of chess.board()) for (const piece of row) if (piece) material += VALUE[piece.type];
  if (material <= 26) return 'end';
  if (ply <= 20 && material >= 70) return 'open';
  return 'mid';
}
const clockBucket = (seconds) => (seconds >= 60 ? 'c60' : seconds >= 30 ? 'c30' : seconds >= 10 ? 'c10' : 'c0');

const emptyCell = () => ({ n: 0, loss: 0, cpl: 0, inacc: 0, mistake: 0, blunder: 0 });
const stats = Object.fromEntries(
  BANDS.map((band) => [
    band,
    {
      players: 0,
      games: 0,
      phase: { open: emptyCell(), mid: emptyCell(), end: emptyCell() },
      clock: { c60: emptyCell(), c30: emptyCell(), c10: emptyCell(), c0: emptyCell() },
      // tempo gasto por lance, como fração do tempo que restava
      time: { open: { n: 0, frac: 0, sec: 0 }, mid: { n: 0, frac: 0, sec: 0 }, end: { n: 0, frac: 0, sec: 0 } },
      results: { total: 0, timeForfeit: 0, plies: 0 },
      // histograma da perda (em pontos de chance de vitória) por lance: 0, <2, <5, <10, <20, <35, 35+
      hist: [0, 0, 0, 0, 0, 0, 0],
    },
  ]),
);
const histIndex = (loss) => (loss <= 0.05 ? 0 : loss < 2 ? 1 : loss < 5 ? 2 : loss < 10 ? 3 : loss < 20 ? 4 : loss < 35 ? 5 : 6);
const books = Object.fromEntries(BANDS.map((band) => [band, new Map()])); // prefixo de lances -> { lance: vezes }
const positions = Object.fromEntries(BANDS.map((band) => [band, []]));
const positionsSeen = Object.fromEntries(BANDS.map((band) => [band, 0]));

function addCell(cell, loss, cpl) {
  cell.n++;
  cell.loss += loss;
  cell.cpl += cpl;
  if (loss >= 20) cell.blunder++;
  else if (loss >= 10) cell.mistake++;
  else if (loss >= 5) cell.inacc++;
}

const TOKEN = /(\d+\.+\s*)|(\{[^}]*\})|([^\s{}]+)/g;

function processGame(headers, movetext) {
  const tc = headers.TimeControl ?? '';
  const [baseText, incText] = tc.split('+');
  const base = Number(baseText);
  const inc = Number(incText ?? 0);
  if (!(base > 0)) return;
  const estimated = base + 40 * inc;
  if (estimated < 180 || estimated >= 480) return; // blitz, pelo critério do Lichess
  const elo = { w: Number(headers.WhiteElo), b: Number(headers.BlackElo) };
  if (!(elo.w > 0) || !(elo.b > 0)) return;
  if (headers.WhiteTitle === 'BOT' || headers.BlackTitle === 'BOT') return;
  const bands = { w: bandOf(elo.w), b: bandOf(elo.b) };
  if (bands.w === null && bands.b === null) return;

  // lances, com avaliação e relógio quando houver
  const moves = [];
  let match;
  TOKEN.lastIndex = 0;
  while ((match = TOKEN.exec(movetext))) {
    if (match[1]) continue;
    if (match[2]) {
      const last = moves[moves.length - 1];
      if (!last) continue;
      const ev = /%eval (#?-?[\d.]+)/.exec(match[2]);
      if (ev) last.cp = evalToCp(ev[1]);
      const clk = /%clk (\d+):(\d+):(\d+)/.exec(match[2]);
      if (clk) last.clk = Number(clk[1]) * 3600 + Number(clk[2]) * 60 + Number(clk[3]);
      continue;
    }
    const token = match[3];
    if (token === '1-0' || token === '0-1' || token === '1/2-1/2' || token === '*') break;
    moves.push({ san: token.replace(/[?!]+$/, '') });
  }
  if (moves.length < 10) return;

  // livro de aberturas humano: o que cada faixa joga de fato nos primeiros lances
  let prefix = '';
  for (let i = 0; i < Math.min(BOOK_PLIES, moves.length); i++) {
    const band = bands[i % 2 === 0 ? 'w' : 'b'];
    if (band !== null) {
      const book = books[band];
      let entry = book.get(prefix);
      if (!entry) book.set(prefix, (entry = {}));
      entry[moves[i].san] = (entry[moves[i].san] ?? 0) + 1;
    }
    prefix += (prefix ? ' ' : '') + moves[i].san;
  }

  for (const side of ['w', 'b']) {
    const band = bands[side];
    if (band === null) continue;
    const r = stats[band].results;
    r.total++;
    r.plies += moves.length;
    if (headers.Termination === 'Time forfeit') {
      const loser = headers.Result === '1-0' ? 'b' : headers.Result === '0-1' ? 'w' : null;
      if (loser === side) r.timeForfeit++;
    }
  }

  const hasEval = moves[0].cp !== undefined;
  if (!hasEval) return;
  const wants = { w: bands.w !== null && stats[bands.w].players < EVAL_GAMES_PER_BAND, b: bands.b !== null && stats[bands.b].players < EVAL_GAMES_PER_BAND };
  if (!wants.w && !wants.b) return;

  const chess = new Chess();
  let before = 20; // avaliação da posição inicial, em centésimos, ponto de vista das brancas
  const clock = { w: base, b: base };
  for (let i = 0; i < moves.length; i++) {
    const side = i % 2 === 0 ? 'w' : 'b';
    const move = moves[i];
    const fen = chess.fen();
    const phase = phaseOf(chess, i + 1);
    let played;
    try {
      played = chess.move(move.san);
    } catch {
      return;
    }
    if (move.cp === undefined) break; // a análise do Lichess termina antes do fim em alguns casos
    const sign = side === 'w' ? 1 : -1;
    const loss = Math.max(0, winPercent(sign * before) - winPercent(sign * move.cp));
    const cpl = Math.max(0, Math.min(1000, sign * (Math.max(-1000, Math.min(1000, before)) - Math.max(-1000, Math.min(1000, move.cp)))));
    const band = bands[side];
    if (band !== null && wants[side]) {
      const s = stats[band];
      addCell(s.phase[phase], loss, cpl);
      s.hist[histIndex(loss)]++;
      const remaining = clock[side];
      addCell(s.clock[clockBucket(remaining)], loss, cpl);
      if (move.clk !== undefined && remaining > 0) {
        const spent = Math.max(0, remaining + inc - move.clk);
        const t = s.time[phase];
        t.n++;
        t.sec += spent;
        t.frac += Math.min(1, spent / Math.max(1, remaining));
      }
      // posições para ajustar os bots: só onde a partida ainda está em jogo
      if (i >= 8 && Math.abs(before) < 600) {
        positionsSeen[band]++;
        const item = { fen, played: played.from + played.to + (played.promotion ?? ''), loss: Math.round(loss * 10) / 10, phase, clock: remaining };
        const list = positions[band];
        if (list.length < POSITIONS_PER_BAND) list.push(item);
        else {
          const j = Math.floor(Math.random() * positionsSeen[band]);
          if (j < POSITIONS_PER_BAND) list[j] = item;
        }
      }
    }
    if (move.clk !== undefined) clock[side] = move.clk;
    before = move.cp;
  }
  for (const side of ['w', 'b']) {
    if (bands[side] !== null && wants[side]) {
      stats[bands[side]].players++;
      stats[bands[side]].games++;
    }
  }
}

const list = await (await fetch('https://database.lichess.org/standard/list.txt')).text();
const source = list.split('\n')[0].trim();
say(`baixando ${source} (até ${LIMIT_MB} MB)`);
const progress = { bytes: 0 };
const lines = remoteLines(source, progress);

let headers = {};
let games = 0;
const done = () => BANDS.every((band) => stats[band].players >= EVAL_GAMES_PER_BAND);
try {
  for await (const line of lines) {
    if (line.startsWith('[')) {
      const m = /^\[(\w+) "(.*)"\]$/.exec(line);
      if (m) headers[m[1]] = m[2];
    } else if (line.startsWith('1.')) {
      games++;
      try {
        processGame(headers, line);
      } catch {
        // partida estranha: ignora
      }
      headers = {};
      if (games % 200000 === 0) {
        say(`${games} partidas, ${(progress.bytes / 1e6).toFixed(0)} MB; com avaliação por faixa: ${BANDS.map((b) => `${b}:${stats[b].players}`).join(' ')}`);
      }
      if (progress.bytes > LIMIT_MB * 1e6 || done()) break;
    }
  }
} catch (error) {
  say(`leitura interrompida: ${error.message}`);
}
say(`fim: ${games} partidas lidas, ${(progress.bytes / 1e6).toFixed(0)} MB`);

const mean = (cell) => (cell.n ? { n: cell.n, loss: +(cell.loss / cell.n).toFixed(3), acpl: +(cell.cpl / cell.n).toFixed(1), inaccuracy: +(cell.inacc / cell.n).toFixed(4), mistake: +(cell.mistake / cell.n).toFixed(4), blunder: +(cell.blunder / cell.n).toFixed(4) } : { n: 0 });
const summary = {
  source,
  note: 'Blitz rated do Lichess. Faixas pelo rating de blitz do Lichess de quem jogou o lance. loss = perda média em pontos de chance de vitória (0 a 100).',
  bands: {},
};
for (const band of BANDS) {
  const s = stats[band];
  const all = emptyCell();
  for (const cell of Object.values(s.phase)) for (const key of Object.keys(all)) all[key] += cell[key];
  const histTotal = s.hist.reduce((a, b) => a + b, 0) || 1;
  summary.bands[band] = {
    playerGames: s.players,
    all: mean(all),
    phase: Object.fromEntries(Object.entries(s.phase).map(([k, v]) => [k, mean(v)])),
    clock: Object.fromEntries(Object.entries(s.clock).map(([k, v]) => [k, mean(v)])),
    time: Object.fromEntries(Object.entries(s.time).map(([k, v]) => [k, v.n ? { n: v.n, seconds: +(v.sec / v.n).toFixed(2), fraction: +(v.frac / v.n).toFixed(4) } : { n: 0 }])),
    lossHistogram: s.hist.map((n) => +(n / histTotal).toFixed(4)),
    timeForfeitRate: s.results.total ? +(s.results.timeForfeit / s.results.total).toFixed(4) : null,
    averagePlies: s.results.total ? +(s.results.plies / s.results.total).toFixed(1) : null,
    blitzGames: s.results.total,
  };
}
writeFileSync(new URL('human-stats.json', DATA), JSON.stringify(summary, null, 1));
writeFileSync(new URL('human-positions.json', DATA), JSON.stringify(positions));

// Livro de aberturas por faixa: só os prefixos vistos várias vezes, e só os lances com alguma frequência.
const bookOut = {};
for (const band of BANDS) {
  const out = {};
  for (const [prefix, entry] of books[band]) {
    const total = Object.values(entry).reduce((a, b) => a + b, 0);
    if (total < 12) continue;
    const kept = Object.entries(entry)
      .filter(([, n]) => n / total >= 0.03 && n >= 3)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 8);
    if (kept.length) out[prefix] = Object.fromEntries(kept);
  }
  bookOut[band] = out;
  say(`livro ${band}: ${Object.keys(out).length} posições`);
}
writeFileSync(new URL('human-books.json', DATA), JSON.stringify(bookOut));
say('gravado tools/data/human-stats.json, human-positions.json, human-books.json');
log.end(() => process.exit(0));
