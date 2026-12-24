// Confere as lições antes de entrarem no app: formato, legalidade dos lances e, com o motor,
// se a resposta pedida é mesmo a melhor (e a única, quando o exercício exige).
//
// Uso: node tools/check-content.mjs            confere tudo
//      node tools/check-content.mjs n0 n1      só essas pastas
//      node tools/check-content.mjs n0/03      só os arquivos cujo caminho contém o texto
//      node tools/check-content.mjs --rapido   sem o motor: só formato, legalidade e repetições
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Chess } from 'chess.js';
import { startEngine, winPercent, lineCp } from './lib/engine.mjs';
import { collectSolution } from '../src/learn/collect.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const base = path.join(root, 'content', 'lessons');
const FAST = process.argv.includes('--rapido');
const filters = process.argv.slice(2).filter((arg) => !arg.startsWith('--'));

const SKILLS = ['rules', 'tactics', 'mates', 'openings', 'endgames', 'strategy', 'calculation', 'practical'];
const SQUARE = /^[a-h][1-8]$/;
const ARROW = /^[a-h][1-8][a-h][1-8]$/;
const SAN = /^(O-O(-O)?|[KQRBN]?[a-h]?[1-8]?x?[a-h][1-8](=[QRBN])?)[+#]?$/;
const PLACEMENT = /^([pnbrqkPNBRQK1-8]{1,8}\/){7}[pnbrqkPNBRQK1-8]{1,8}$/;
const TEST_TYPES = ['move', 'line', 'squares', 'choice'];
const DEPTH = 14;

const puzzleIndex = existsSync(path.join(root, 'public/puzzles/index.json'))
  ? JSON.parse(readFileSync(path.join(root, 'public/puzzles/index.json'), 'utf8'))
  : null;

const files = [];
for (const dir of existsSync(base) ? readdirSync(base).sort() : []) {
  const full = path.join(base, dir);
  if (!/^n[0-4]$/.test(dir)) continue;
  for (const name of readdirSync(full).sort()) {
    if (!name.endsWith('.json')) continue;
    const rel = `${dir}/${name}`;
    if (filters.length === 0 || filters.some((f) => rel.includes(f))) files.push({ dir, name, rel, full: path.join(full, name) });
  }
}

const engine = FAST ? null : await startEngine();
let errors = 0;
let warnings = 0;
const ids = new Map();
const orders = new Map();

function checkText(text, where, report, { max = 420 } = {}) {
  if (!text || typeof text !== 'object' || typeof text.pt !== 'string' || typeof text.en !== 'string') {
    return report.error(`${where}: texto precisa de "pt" e "en"`);
  }
  for (const lang of ['pt', 'en']) {
    const value = text[lang];
    if (!value.trim()) report.error(`${where}.${lang}: texto vazio`);
    if (value.length > max) report.error(`${where}.${lang}: texto longo demais (${value.length} > ${max})`);
    for (const match of value.matchAll(/\[([^\]]*)\]/g)) {
      if (!SAN.test(match[1])) report.error(`${where}.${lang}: "[${match[1]}]" não é um lance em notação inglesa (ex.: [Nf3], [exd5], [O-O])`);
    }
    if (/\u2014/.test(value)) report.error(`${where}.${lang}: não use travessão longo; reescreva com vírgula ou ponto`);
  }
  const moves = (v) => [...v.matchAll(/\[([^\]]*)\]/g)].map((m) => m[1]).sort().join(' ');
  if (moves(text.pt) !== moves(text.en)) report.warn(`${where}: os lances entre colchetes diferem entre pt e en`);
}

function checkShown(step, where, report) {
  for (const arrow of step.arrows ?? []) if (!ARROW.test(arrow)) report.error(`${where}: seta inválida "${arrow}" (use "e2e4")`);
  for (const square of step.squares ?? []) if (!SQUARE.test(square)) report.error(`${where}: casa inválida "${square}"`);
  if (step.orientation !== undefined && step.orientation !== 'w' && step.orientation !== 'b') report.error(`${where}: orientation deve ser "w" ou "b"`);
}

/** FEN só para mostrar: completo (conferido) ou apenas a parte das peças, quando não há os dois reis. */
function checkDisplayFen(fen, where, report) {
  if (typeof fen !== 'string') return report.error(`${where}: falta o fen`);
  const placement = fen.split(' ')[0];
  if (!PLACEMENT.test(placement)) return report.error(`${where}: fen malformado`);
  for (const row of placement.split('/')) {
    const width = [...row].reduce((sum, c) => sum + (/\d/.test(c) ? Number(c) : 1), 0);
    if (width !== 8) return report.error(`${where}: fileira "${row}" do fen não soma 8 casas`);
  }
  const kings = (placement.match(/K/g) ?? []).length === 1 && (placement.match(/k/g) ?? []).length === 1;
  if (kings && fen.includes(' ')) loadFen(fen, where, report);
}

function loadFen(fen, where, report) {
  let chess;
  try {
    chess = new Chess(fen);
  } catch (error) {
    report.error(`${where}: fen inválido (${error.message})`);
    return null;
  }
  // O chess.js aceita posições que não acontecem numa partida.
  const mover = chess.turn();
  const other = mover === 'w' ? 'b' : 'w';
  if (chess.isAttacked(chess.findPiece({ type: 'k', color: other })[0], mover)) report.error(`${where}: posição impossível: quem não tem a vez está em xeque`);
  for (const color of ['w', 'b']) {
    const has = (type) => chess.findPiece({ type, color }).length;
    const spare = 8 - has('p');
    // cada peça além das de origem custou um peão promovido
    const extra = Math.max(0, has('q') - 1) + ['r', 'b', 'n'].reduce((sum, type) => sum + Math.max(0, has(type) - 2), 0);
    if (spare < 0 || extra > spare) report.error(`${where}: posição impossível: ${color === 'w' ? 'as brancas' : 'as pretas'} têm peças demais`);
  }
  return chess;
}

/** O que torna dois exercícios o mesmo: a posição e a resposta (na escolha, a posição e a pergunta). */
const sameKey = (step) => {
  const fen = step?.fen?.split(' ').slice(0, 2).join(' ');
  if (!fen) return null;
  if (step.type === 'move') return `${fen} ${step.solutions}`;
  if (step.type === 'line') return `${fen} ${step.moves}`;
  if (step.type === 'squares') return `${fen} ${step.answer}`;
  if (step.type === 'choice') return `${fen} ${step.text?.pt}`;
  return null;
};
const seen = new Map();

/** Quem não sabe chuta a opção mais longa: a certa não pode se destacar pelo tamanho. */
function checkLength(step, where, report) {
  const right = step.options[step.answer]?.pt?.length ?? 0;
  const longest = Math.max(...step.options.filter((_, i) => i !== step.answer).map((option) => option.pt?.length ?? 0));
  if (right > longest * 1.4 && right > longest + 12) report.warn(`${where}: a opção certa é bem mais longa que as outras (${right} contra ${longest}); encurte-a e leve o porquê para "explain"`);
}

const uci = (move) => move.from + move.to + (move.promotion ?? '');

async function verifyMove(chess, solutions, mode, where, report, depth = DEPTH) {
  const legal = chess.moves({ verbose: true });
  const bySan = new Map(legal.map((m) => [m.san, m]));
  const wanted = solutions.map((s) => uci(bySan.get(s)));
  const k = Math.min(legal.length, solutions.length + 2);
  const { lines } = await engine.analyse(chess.fen(), { depth, multipv: k });
  if (lines.length === 0) return report.error(`${where}: o motor não avaliou a posição`);
  const best = lines[0];
  const sanOf = (u) => legal.find((m) => uci(m) === u)?.san ?? u;

  if (mode === 'mate') {
    if (!(best.mate > 0)) return report.error(`${where}: verify "mate", mas o motor não vê mate (melhor: ${sanOf(best.move)})`);
    for (const [i, u] of wanted.entries()) {
      let line = lines.find((l) => l.move === u);
      if (!line) line = (await engine.analyse(chess.fen(), { depth, searchmoves: [u] })).lines[0];
      if (!(line?.mate > 0) || line.mate !== best.mate) {
        report.error(`${where}: ${solutions[i]} não dá o mate mais rápido (mate em ${best.mate} com ${sanOf(best.move)})`);
      }
    }
    for (const line of lines) {
      if (!wanted.includes(line.move) && line.mate === best.mate) {
        report.error(`${where}: ${sanOf(line.move)} também dá mate em ${best.mate}; inclua em "solutions" ou mude a posição`);
      }
    }
    return;
  }

  const bestWin = winPercent(lineCp(best));
  for (const [i, u] of wanted.entries()) {
    let line = lines.find((l) => l.move === u);
    if (!line) line = (await engine.analyse(chess.fen(), { depth, searchmoves: [u] })).lines[0];
    if (!line) {
      report.error(`${where}: o motor não avaliou ${solutions[i]}`);
      continue;
    }
    const loss = bestWin - winPercent(lineCp(line));
    const cpDiff = lineCp(best) - lineCp(line);
    // Erro se perde chance de vitória, ou se havia mate forçado e a resposta não é mate.
    if (loss > 6 || (best.mate > 0 && line.mate === undefined)) {
      report.error(`${where}: ${solutions[i]} não é bom o bastante; o motor prefere ${sanOf(best.move)} (${fmt(best)} contra ${fmt(line)})`);
    } else if (cpDiff > 250) {
      report.warn(`${where}: ${solutions[i]} ganha, mas ${sanOf(best.move)} é bem mais forte (${fmt(best)} contra ${fmt(line)})`);
    }
  }
  for (const line of lines) {
    if (wanted.includes(line.move)) continue;
    const loss = bestWin - winPercent(lineCp(line));
    const cpDiff = lineCp(best) - lineCp(line);
    if (loss < 4 && cpDiff < 120) {
      report.error(`${where}: ${sanOf(line.move)} é tão bom quanto a resposta (${fmt(line)} contra ${fmt(best)}); inclua em "solutions" ou mude a posição`);
    }
  }
}

const fmt = (line) => (line.mate !== undefined ? `mate ${line.mate}` : (line.cp / 100).toFixed(1));

async function checkMoveStep(step, where, report) {
  checkShown(step, where, report);
  checkText(step.text, `${where}.text`, report);
  if (step.hint) checkText(step.hint, `${where}.hint`, report);
  if (step.explain) checkText(step.explain, `${where}.explain`, report);
  const chess = loadFen(step.fen, where, report);
  if (!chess) return;
  if (!Array.isArray(step.solutions) || step.solutions.length === 0) return report.error(`${where}: falta "solutions"`);
  const legal = chess.moves();
  let ok = true;
  for (const san of step.solutions) {
    if (!legal.includes(san)) {
      ok = false;
      report.error(`${where}: solução "${san}" não é um lance legal aqui. Legais: ${legal.join(' ')}`);
    }
  }
  for (const [san, text] of Object.entries(step.wrong ?? {})) {
    if (!legal.includes(san)) report.error(`${where}: "wrong" cita "${san}", que não é legal aqui`);
    if (step.solutions.includes(san)) report.error(`${where}: "${san}" está em "solutions" e em "wrong"`);
    checkText(text, `${where}.wrong.${san}`, report);
  }
  const mode = step.verify ?? 'best';
  if (!['best', 'mate', 'none'].includes(mode)) return report.error(`${where}: verify inválido`);
  if (ok && mode !== 'none' && engine) await verifyMove(chess, step.solutions, mode, where, report, step.depth);
}

async function checkLineStep(step, where, report) {
  checkShown(step, where, report);
  checkText(step.text, `${where}.text`, report);
  if (step.hint) checkText(step.hint, `${where}.hint`, report);
  if (step.explain) checkText(step.explain, `${where}.explain`, report);
  const chess = loadFen(step.fen, where, report);
  if (!chess) return;
  if (!Array.isArray(step.moves) || step.moves.length < 3) return report.error(`${where}: "moves" precisa de pelo menos 3 lances (seu, resposta, seu)`);
  if (step.moves.length % 2 === 0) return report.error(`${where}: a linha precisa terminar num lance do aluno (quantidade ímpar de lances)`);
  const mode = step.verify ?? 'best';
  if (!['best', 'mate', 'none'].includes(mode)) return report.error(`${where}: verify inválido`);

  const depth = step.depth ?? DEPTH + 2;
  for (const [i, entry] of step.moves.entries()) {
    const options = String(entry).split('|');
    const last = i === step.moves.length - 1;
    const mine = i % 2 === 0;
    if (options.length > 1 && !last) return report.error(`${where}: alternativas com "|" só no último lance da linha (lance ${i + 1})`);
    const legal = chess.moves();
    for (const san of options) {
      if (!legal.includes(san)) return report.error(`${where}: lance ${i + 1} "${san}" não é legal. Legais: ${legal.join(' ')}`);
    }
    if (mine && mode !== 'none' && engine) {
      const left = (step.moves.length - i + 1) / 2;
      if (mode === 'mate') {
        const { lines } = await engine.analyse(chess.fen(), { depth, multipv: Math.min(legal.length, options.length + 1) });
        const best = lines[0];
        const bySan = new Map(chess.moves({ verbose: true }).map((m) => [m.san, uci(m)]));
        if (!(best?.mate > 0)) report.error(`${where}: lance ${i + 1}: o motor não vê mate aqui`);
        else if (best.mate < left) report.error(`${where}: lance ${i + 1}: há mate mais rápido (em ${best.mate}, a linha leva ${left})`);
        else if (best.mate > left) report.error(`${where}: lance ${i + 1}: a linha dá mate em ${left}, mas o motor só vê mate em ${best.mate}; a defesa escolhida não é a melhor`);
        else {
          const wanted = options.map((s) => bySan.get(s));
          for (const line of lines) {
            if (line.mate === best.mate && !wanted.includes(line.move)) {
              const san = [...bySan.entries()].find(([, u]) => u === line.move)?.[0];
              report.error(`${where}: lance ${i + 1}: ${san} também dá mate em ${best.mate}; ${last ? 'inclua com "|"' : 'mude a posição ou a linha'}`);
            }
          }
          for (const w of wanted) {
            if (!lines.some((l) => l.move === w && l.mate === best.mate)) {
              const check = (await engine.analyse(chess.fen(), { depth, searchmoves: [w] })).lines[0];
              if (check?.mate !== best.mate) report.error(`${where}: lance ${i + 1}: "${entry}" não mantém o mate mais rápido`);
            }
          }
        }
      } else {
        await verifyMove(chess, options, 'best', `${where} lance ${i + 1}`, report, step.depth);
      }
    }
    chess.move(options[0]);
  }
  if (mode === 'mate' && !chess.isCheckmate()) report.error(`${where}: verify "mate", mas a linha não termina em xeque-mate`);
}

async function checkStep(step, where, report, inTest) {
  if (!step || typeof step !== 'object') return report.error(`${where}: passo malformado`);
  if (inTest && !TEST_TYPES.includes(step.type)) return report.error(`${where}: no teste só valem passos ${TEST_TYPES.join(', ')}`);
  switch (step.type) {
    case 'explain':
      checkShown(step, where, report);
      checkText(step.text, `${where}.text`, report, { max: 520 });
      if (step.fen !== undefined) checkDisplayFen(step.fen, where, report);
      else if (step.arrows || step.squares) report.error(`${where}: setas ou casas sem fen`);
      break;
    case 'move':
      await checkMoveStep(step, where, report);
      break;
    case 'line':
      await checkLineStep(step, where, report);
      break;
    case 'squares':
      checkShown(step, where, report);
      checkText(step.text, `${where}.text`, report);
      if (step.explain) checkText(step.explain, `${where}.explain`, report);
      checkDisplayFen(step.fen, where, report);
      if (!Array.isArray(step.answer) || step.answer.length === 0) report.error(`${where}: falta "answer"`);
      else {
        for (const square of step.answer) if (!SQUARE.test(square)) report.error(`${where}: casa inválida "${square}" em answer`);
        if (new Set(step.answer).size !== step.answer.length) report.error(`${where}: casas repetidas em answer`);
        if (step.answer.length > 16) report.warn(`${where}: ${step.answer.length} casas para marcar é muito`);
      }
      break;
    case 'choice':
      checkShown(step, where, report);
      checkText(step.text, `${where}.text`, report);
      if (step.explain) checkText(step.explain, `${where}.explain`, report);
      if (step.fen !== undefined) checkDisplayFen(step.fen, where, report);
      if (!Array.isArray(step.options) || step.options.length < 2 || step.options.length > 5) report.error(`${where}: "options" precisa de 2 a 5 itens`);
      else {
        step.options.forEach((option, i) => checkText(option, `${where}.options[${i}]`, report, { max: 160 }));
        if (!Number.isInteger(step.answer) || step.answer < 0 || step.answer >= step.options.length) report.error(`${where}: "answer" fora das opções`);
        else checkLength(step, where, report);
      }
      break;
    case 'collect': {
      checkText(step.text, `${where}.text`, report);
      if (!'RBQNKP'.includes(step.piece) || String(step.piece).length !== 1) return report.error(`${where}: piece inválida`);
      const squares = [step.at, ...(step.targets ?? []), ...(step.blocks ?? [])];
      if (squares.some((s) => !SQUARE.test(s))) return report.error(`${where}: casa inválida`);
      if (new Set(squares).size !== squares.length) return report.error(`${where}: casas repetidas entre at, targets e blocks`);
      if (!step.targets?.length) return report.error(`${where}: falta "targets"`);
      if (step.piece === 'P' && step.targets.some((s) => s[1] <= step.at[1])) return report.error(`${where}: o peão não alcança alvos atrás ou ao lado dele`);
      const min = collectSolution(step.piece, step.at, step.targets, step.blocks ?? [], 14);
      if (min === null) report.error(`${where}: impossível capturar todos os alvos`);
      else if (step.maxMoves !== undefined && step.maxMoves < min) report.error(`${where}: maxMoves ${step.maxMoves}, mas o mínimo é ${min}`);
      break;
    }
    case 'play': {
      checkText(step.text, `${where}.text`, report);
      if (step.explain) checkText(step.explain, `${where}.explain`, report);
      const chess = loadFen(step.fen, where, report);
      if (!chess) break;
      if (!['mate', 'draw', 'promote', 'convert', 'hold'].includes(step.goal)) return report.error(`${where}: goal inválido`);
      if (chess.isGameOver()) return report.error(`${where}: a posição já terminou`);
      if (!engine) break;
      const { lines } = await engine.analyse(chess.fen(), { depth: step.depth ?? 18 });
      const cp = lineCp(lines[0]);
      if (step.goal === 'mate' && cp < 500) report.error(`${where}: para "mate" o aluno precisa estar ganhando com folga (motor: ${fmt(lines[0])})`);
      if (step.goal === 'promote' && cp < 200) report.error(`${where}: para "promote" o aluno precisa estar ganhando (motor: ${fmt(lines[0])})`);
      if (step.goal === 'convert' && cp < 100) report.error(`${where}: para "convert" o aluno precisa estar melhor (motor: ${fmt(lines[0])})`);
      if (step.goal === 'hold' && cp < -100) report.error(`${where}: para "hold" o aluno não pode começar pior (motor: ${fmt(lines[0])})`);
      if (step.goal === 'draw' && cp < -250) report.error(`${where}: para "draw" a posição precisa ser defensável (motor: ${fmt(lines[0])})`);
      if (step.goal === 'mate' && lines[0].mate === undefined) report.warn(`${where}: o motor ganha, mas não achou o mate na profundidade 18 (${fmt(lines[0])})`);
      if (step.goal === 'mate' && step.maxMoves && lines[0].mate > step.maxMoves) report.error(`${where}: maxMoves ${step.maxMoves}, mas o mate mais rápido leva ${lines[0].mate}`);
      break;
    }
    case 'puzzles': {
      checkText(step.text, `${where}.text`, report);
      if (!Array.isArray(step.themes) || step.themes.length === 0) return report.error(`${where}: falta "themes"`);
      if (!Array.isArray(step.rating) || step.rating.length !== 2 || !(step.rating[0] < step.rating[1])) return report.error(`${where}: rating deve ser [mínimo, máximo]`);
      if (!Number.isInteger(step.count) || step.count < 2 || step.count > 10) return report.error(`${where}: count de 2 a 10`);
      if (puzzleIndex) {
        let available = 0;
        for (const [band, info] of Object.entries(puzzleIndex.bands)) {
          const from = Number(band);
          if (from + 200 <= step.rating[0] || from >= step.rating[1]) continue;
          for (const theme of step.themes) {
            if (!puzzleIndex.themes[theme]) report.error(`${where}: tema "${theme}" não existe no banco de problemas`);
            available += info.themes[theme] ?? 0;
          }
        }
        if (available < step.count * 3) report.error(`${where}: só ${available} problemas com esses temas nessa faixa`);
      }
      break;
    }
    default:
      report.error(`${where}: tipo de passo desconhecido "${step.type}"`);
  }
}

for (const file of files) {
  const messages = [];
  const report = {
    error: (text) => (errors++, messages.push(`  ERRO   ${text}`)),
    warn: (text) => (warnings++, messages.push(`  aviso  ${text}`)),
  };
  let lesson;
  try {
    lesson = JSON.parse(readFileSync(file.full, 'utf8'));
  } catch (error) {
    report.error(`JSON inválido: ${error.message}`);
  }
  if (lesson) {
    const level = Number(file.dir[1]);
    const nameMatch = /^(\d\d)-([a-z0-9-]+)\.json$/.exec(file.name);
    if (!nameMatch) report.error('nome do arquivo deve ser "NN-assunto.json"');
    else {
      if (lesson.id !== `n${level}-${nameMatch[1]}-${nameMatch[2]}`) report.error(`id deve ser "n${level}-${nameMatch[1]}-${nameMatch[2]}"`);
    }
    if (lesson.level !== level) report.error(`level deve ser ${level}`);
    // A ordem do curso pode ser diferente do NN do arquivo: o id fica para sempre, a ordem pode mudar.
    const place = `${level}:${lesson.order}`;
    if (!Number.isInteger(lesson.order) || lesson.order < 1) report.error('order deve ser um número inteiro a partir de 1');
    else if (orders.has(place)) report.error(`order ${lesson.order} repetido no nível (também em ${orders.get(place)})`);
    orders.set(place, file.rel);
    if (ids.has(lesson.id)) report.error(`id repetido (também em ${ids.get(lesson.id)})`);
    ids.set(lesson.id, file.rel);
    checkText(lesson.title, 'title', report, { max: 60 });
    checkText(lesson.summary, 'summary', report, { max: 200 });
    if (!Number.isInteger(lesson.minutes) || lesson.minutes < 2 || lesson.minutes > 30) report.error('minutes de 2 a 30');
    if (!SKILLS.includes(lesson.skill)) report.error(`skill deve ser um de: ${SKILLS.join(', ')}`);
    if (!Array.isArray(lesson.steps) || lesson.steps.length < 5 || lesson.steps.length > 18) report.error('steps: de 5 a 18 passos');
    if (!Array.isArray(lesson.test) || lesson.test.length < 4 || lesson.test.length > 10) report.error('test: de 4 a 10 perguntas');
    const interactive = (lesson.steps ?? []).filter((s) => s?.type !== 'explain').length;
    if (interactive < 3) report.error('a lição precisa de pelo menos 3 passos em que o aluno faz alguma coisa');
    for (const [i, step] of (lesson.steps ?? []).entries()) await checkStep(step, `steps[${i}] (${step?.type})`, report, false);
    for (const [i, step] of (lesson.test ?? []).entries()) await checkStep(step, `test[${i}] (${step?.type})`, report, true);
    for (const [part, list] of [['steps', lesson.steps ?? []], ['test', lesson.test ?? []]]) {
      for (const [i, step] of list.entries()) {
        const key = sameKey(step);
        const before = key && seen.get(key);
        if (before) report.warn(`${part}[${i}]: ${before.rel === file.rel && part === 'test' && before.part === 'steps' ? 'a prova repete a aula' : 'exercício repetido'} (igual a ${before.rel} ${before.part}[${before.i}])`);
        else if (key) seen.set(key, { rel: file.rel, part, i });
      }
    }
  }
  console.log(`${messages.some((m) => m.startsWith('  ERRO')) ? 'x' : 'ok'} ${file.rel}${lesson ? `  (${lesson.steps?.length ?? 0} passos, ${lesson.test?.length ?? 0} no teste)` : ''}`);
  for (const message of messages) console.log(message);
}

console.log(`\n${files.length} lições conferidas: ${errors} erro(s), ${warnings} aviso(s).`);
engine?.quit();
process.exit(errors > 0 ? 1 : 0);
