// Monta public/puzzles/drills.json: as posições dos treinos de atenção e as posições sem golpe.
// Tudo sai do banco de problemas e só entra o que a regra e o motor respondem do mesmo jeito, sem margem para dúvida.
// Uso: node tools/build-drills.mjs [quantas de cada treino] [profundidade]
import { fork } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Chess } from 'chess.js';
import { lineCp, startEngine, winPercent } from './lib/engine.mjs';
import { capturesOf, isSafe, looseSquares, passTurn, pieceCount, VALUE } from '../src/train/drills.ts';

const DEPTH = Number(process.argv[3] ?? 14);
const KINDS = ['loose', 'safe', 'threat', 'quiet'];
/** O trabalho é dividido em processos: cada um cuida de uma parte do banco e devolve a sua cota. */
const PARTS = 10;
/** Tantos "sim" quanto "não" em "É seguro capturar?": sobram capturas defendidas, e chutar "não" não pode compensar. */
function balance(safe) {
  const yes = safe.filter((item) => isSafe(item)).length;
  let extra = safe.length - 2 * yes;
  return safe.filter((item) => item.reason !== 'defended' || extra-- <= 0);
}
const part = process.argv[4] === undefined ? null : Number(process.argv[4]);
if (part === null) {
  const pieces = await Promise.all(
    Array.from({ length: PARTS }, (_, i) =>
      new Promise((resolve, reject) => {
        const child = fork(fileURLToPath(import.meta.url), [process.argv[2] ?? '240', String(DEPTH), String(i)]);
        child.on('message', resolve);
        child.on('exit', (code) => code && reject(new Error(`parte ${i} falhou`)));
      }),
    ),
  );
  const all = Object.fromEntries(KINDS.map((kind) => [kind, pieces.flatMap((piece) => piece[kind])]));
  all.safe = balance(all.safe);
  writeFileSync(new URL('../public/puzzles/drills.json', import.meta.url), JSON.stringify(all));
  console.log(KINDS.map((kind) => `${kind} ${all[kind].length}`).join(', '));
  process.exit(0);
}
const PER_KIND = Number(process.argv[2]) / PARTS;
const engine = await startEngine();
const win = (line) => winPercent(lineCp(line));
const search = async (fen, options = {}) => (await engine.analyse(fen, { depth: DEPTH, ...options })).lines;

// Sorteio com semente: rodar de novo dá o mesmo arquivo.
let seed = 20261224;
const random = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
const play = (fen, uci) => {
  const chess = new Chess(fen);
  chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
  return chess.fen();
};

const rows = [];
for (const band of [400, 600, 800, 1000, 1200, 1400, 1600]) {
  for (const [, fen, moves, rating] of JSON.parse(readFileSync(new URL(`../public/puzzles/b${band}.json`, import.meta.url), 'utf8'))) rows.push({ fen, moves: moves.split(' '), rating });
}
for (let i = rows.length - 1; i > 0; i--) {
  const j = Math.floor(random() * (i + 1));
  [rows[i], rows[j]] = [rows[j], rows[i]];
}

/** Cotas por quantidade de peças: um terço de tabuleiros quase vazios, um terço médios, um terço cheios. */
const sizes = {};
const room = (kind, fen, limit = PER_KIND) => {
  const n = pieceCount(fen);
  const key = `${kind}:${n <= 13 ? 0 : n <= 20 ? 1 : 2}`;
  return (sizes[key] ?? 0) < limit / 3 ? () => (sizes[key] = (sizes[key] ?? 0) + 1) : null;
};

async function loose(fen) {
  const take = room('loose', fen);
  const answer = take && looseSquares(fen);
  if (!answer || answer.length === 0 || answer.length > 3) return;
  const captures = capturesOf(fen);
  // Precisa haver o que descartar: pelo menos uma captura ruim ou uma troca.
  if (!captures.some((capture) => !answer.includes(capture.to))) return;
  const [best] = await search(fen);
  let top = false;
  for (const square of answer) {
    const [line] = await search(fen, { searchmoves: captures.filter((capture) => capture.to === square).map((capture) => capture.move) });
    const loss = win(best) - win(line);
    if (loss > 12 || (answer.length === 1 && loss > 4)) return;
    if (loss <= 4) top = true;
  }
  if (!top) return;
  take();
  return { fen, answer };
}

async function safe(fen) {
  if (new Chess(fen).inCheck()) return;
  const captures = capturesOf(fen).filter((capture) => capture.move.length === 4);
  const found = [];
  const [best] = await search(fen);
  for (const capture of captures) {
    const gain = VALUE[capture.target] - VALUE[capture.attacker];
    const wantYes = capture.target !== 'p' && (!capture.recapture || gain >= 2);
    const wantNo = capture.recapture ? gain <= -2 : !wantYes || capture.target !== 'p';
    if (!wantYes && !wantNo) continue;
    const [line] = await search(fen, { searchmoves: [capture.move] });
    const loss = win(best) - win(line);
    const punish = line.pv.slice(1, 4);
    if (wantYes && loss <= 4) found.push({ fen, move: capture.move, reason: capture.recapture ? 'gain' : 'free', line: punish.slice(0, 1) });
    else if (loss >= 18 && lineCp(best) - lineCp(line) >= 250 && punish.length > 0) {
      const back = punish[0].slice(2, 4) === capture.to;
      if (capture.recapture && gain <= -2 && back) found.push({ fen, move: capture.move, reason: 'defended', line: punish.slice(0, 1) });
      else if (!capture.recapture && line.mate !== undefined && line.mate < 0 && line.mate >= -2) found.push({ fen, move: capture.move, reason: 'mate', line: line.pv.slice(1) });
      else if (!capture.recapture && VALUE[capture.target] <= 5 && punish.length === 3) {
        // Armadilha só entra se o castigo aparece no tabuleiro em até dois lances: mais material perdido do que ganho.
        const chess = new Chess(play(fen, capture.move));
        let lost = -VALUE[capture.target];
        for (const [i, uci] of punish.entries()) {
          const move = chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
          if (move.captured) lost += (i % 2 === 0 ? 1 : -1) * VALUE[move.captured];
        }
        if (lost >= 2) found.push({ fen, move: capture.move, reason: 'trap', line: punish });
      }
    }
  }
  // Uma pergunta por posição; metade "sim", metade "não", e as armadilhas são a minoria.
  const quota = { free: 0.25, gain: 0.25, defended: 0.3, mate: 0.1, trap: 0.1 };
  for (const item of found.sort(() => random() - 0.5)) {
    const take = room(`safe-${item.reason}`, fen, PER_KIND * quota[item.reason]);
    if (!take) continue;
    take();
    return item;
  }
}

async function threat(fen) {
  const take = room('threat', fen);
  const passed = take && passTurn(fen);
  if (!passed) return;
  // Busca rasa primeiro: a maioria das posições cai fora aqui.
  const [guess] = await search(passed, { depth: 10 });
  const winning = (capture) => !capture.recapture || VALUE[capture.attacker] + 2 <= VALUE[capture.target];
  if (guess.mate !== 1 && !capturesOf(passed).some((capture) => capture.move === guess.move && capture.target !== 'p' && winning(capture))) return;
  const [now] = await search(fen);
  const lines = await search(passed, { multipv: 8 });
  const [best] = lines;
  if (lines.length < 4) return;
  if (now.mate !== undefined && now.mate > 0) return; // quem está na vez dá mate: a ameaça do outro não importa
  const chess = new Chess(passed);
  const mates = chess.moves({ verbose: true }).filter((move) => move.san.endsWith('#')).map((move) => move.from + move.to + (move.promotion ?? ''));
  if (mates.length > 0) {
    if (mates.length > 2 || win(now) < 20) return;
    const quota = room('threat-mate', fen, PER_KIND * 0.4);
    if (!quota) return;
    quota();
    take();
    return { fen, answer: mates, kind: 'mate', defence: now.move };
  }
  if (best.mate !== undefined) return;
  const captures = capturesOf(passed);
  const main = captures.find((capture) => capture.move === best.move);
  if (!main || main.target === 'p') return;
  if (!winning(main)) return;
  const answer = [];
  for (const line of lines) {
    const drop = lineCp(best) - lineCp(line);
    const capture = captures.find((item) => item.move === line.move);
    if (capture && capture.to === main.to && winning(capture) && drop <= 150) answer.push(line.move);
    else if (drop < 200) return; // outra coisa quase tão boa: a pergunta teria duas respostas
  }
  // A ameaça é de verdade: passar a vez custa caro, e dá para se defender.
  if (lineCp(best) + lineCp(now) < 200 || win(now) < 20) return;
  take();
  return { fen, answer, kind: main.recapture ? 'gain' : 'free', defence: now.move };
}

async function quiet(fen, rating) {
  if (rating < 1000) return;
  const limit = PER_KIND * 0.75;
  if ((sizes.quiet ?? 0) >= limit) return;
  const [setup] = await search(fen);
  if (Math.abs(lineCp(setup)) > 70 || new Chess(fen).get(setup.move.slice(2, 4))) return;
  const after = play(fen, setup.move);
  const chess = new Chess(after);
  const moves = chess.moves({ verbose: true });
  if (chess.inCheck() || moves.length < 20 || !moves.some((move) => move.captured) || !moves.some((move) => move.san.includes('+'))) return;
  const glance = await search(after, { multipv: 6, depth: 9 });
  if (Math.abs(lineCp(glance[0])) > 90 || lineCp(glance[0]) - lineCp(glance.at(-1)) > 60) return;
  const lines = await search(after, { multipv: moves.length });
  if (lines.length !== moves.length) return;
  const top = lineCp(lines[0]);
  if (Math.abs(top) > 60 || lines.filter((line) => top - lineCp(line) <= 35).length < 6) return;
  const good = lines.filter((line) => top - lineCp(line) <= 100).map((line) => line.move);
  // Entre "serve" e "é erro" tem de haver folga: nada de lance que custa quase um peão sendo recusado.
  if (moves.length - good.length < 5) return;
  sizes.quiet = (sizes.quiet ?? 0) + 1;
  return { fen, setup: setup.move, good, rating };
}

const out = { loose: [], safe: [], threat: [], quiet: [] };
const goal = { loose: PER_KIND, safe: PER_KIND, threat: PER_KIND, quiet: PER_KIND * 0.75 };
const jobs = { loose: (row, i, after) => loose(i % 8 < 4 ? after : row.fen), safe: (row, i, after) => safe(i % 2 ? after : row.fen), threat: (row) => threat(row.fen), quiet: (row) => quiet(row.fen, row.rating) };
const mine = rows.filter((_, i) => i % PARTS === part);
for (const [i, row] of mine.entries()) {
  const after = play(row.fen, row.moves[0]);
  // Uma posição não aparece em dois treinos: cada problema serve a um só, em rodízio.
  for (let k = 0; k < KINDS.length; k++) {
    const kind = KINDS[(i + k) % KINDS.length];
    if (out[kind].length >= goal[kind]) continue;
    const item = await jobs[kind](row, i, after);
    if (!item) continue;
    out[kind].push(item);
    break;
  }
  if (i % 200 === 0) console.log(part, i, KINDS.map((kind) => `${kind} ${out[kind].length}`).join(', '));
  if (KINDS.every((kind) => out[kind].length >= goal[kind])) break;
}
process.send(out, () => process.exit(0));
