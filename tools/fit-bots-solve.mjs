// Ajuste dos bots (passo 2): a partir das medidas de tools/fit-bots.mjs, acha para cada faixa de rating
// a profundidade e a folga que fazem o bot errar tanto quanto os humanos daquela faixa.
// Uso: node tools/fit-bots-solve.mjs. Grava src/bots/fit.json.
import { readFileSync, writeFileSync } from 'node:fs';

const BANDS = [600, 800, 1000, 1200, 1400, 1600, 1800, 2000, 2200, 2400];
const PHASES = ['open', 'mid', 'end'];
const DEPTHS = [1, 2, 3, 4, 5, 6, 7, 8];
const read = (band) => JSON.parse(readFileSync(new URL(`./data/fit/${band}.json`, import.meta.url), 'utf8'));

// Cada posição: perda verdadeira de cada lance, o que cada profundidade vê, e o lance que o humano jogou.
const data = {};
for (const band of BANDS) {
  data[band] = read(band).map((position) => {
    const best = Math.max(...position.moves.map((move) => move.w));
    const moves = position.moves.map((move) => ({ m: move.m, loss: best - move.w, s: move.s }));
    const human = moves.find((move) => move.m === position.played);
    return { phase: position.phase, moves, human: human ? human.loss : null, played: position.played };
  });
}

const mean = (list) => (list.length ? list.reduce((sum, value) => sum + value, 0) / list.length : 0);

// Perda humana por faixa e fase, medida com o mesmo motor. A amostra por faixa é pequena,
// então alisamos com uma reta de mínimos quadrados sobre o rating (em escala log, porque a perda não fica negativa).
const human = {};
for (const phase of PHASES) {
  const points = BANDS.map((band) => {
    const losses = data[band].filter((p) => p.phase === phase && p.human !== null).map((p) => p.human);
    return { x: band + 100, y: Math.log(Math.max(0.3, mean(losses))), n: losses.length };
  }).filter((point) => point.n >= 15);
  const weight = points.reduce((sum, p) => sum + p.n, 0);
  const mx = points.reduce((sum, p) => sum + p.n * p.x, 0) / weight;
  const my = points.reduce((sum, p) => sum + p.n * p.y, 0) / weight;
  const slope = points.reduce((sum, p) => sum + p.n * (p.x - mx) * (p.y - my), 0) / points.reduce((sum, p) => sum + p.n * (p.x - mx) ** 2, 0);
  human[phase] = (band) => Math.exp(my + slope * (band + 100 - mx));
  console.log(`perda humana, ${phase}: ${BANDS.map((band) => `${band}:${Math.exp(points.find((p) => p.x === band + 100)?.y ?? NaN).toFixed(1)}→${human[phase](band).toFixed(1)}`).join('  ')}`);
}

/** O que o modelo faz numa posição: probabilidade de cada lance com visão de profundidade d e folga T. */
function distribution(position, depthIndex, temp) {
  let best = -Infinity;
  for (const move of position.moves) if ((move.s[depthIndex] ?? 0) > best) best = move.s[depthIndex] ?? 0;
  let total = 0;
  const weights = position.moves.map((move) => {
    const weight = Math.exp(((move.s[depthIndex] ?? 0) - best) / temp);
    total += weight;
    return weight;
  });
  return weights.map((weight) => weight / total);
}

function expectedLoss(positions, depthIndex, temp) {
  let sum = 0;
  for (const position of positions) {
    const probabilities = distribution(position, depthIndex, temp);
    for (let i = 0; i < probabilities.length; i++) sum += probabilities[i] * position.moves[i].loss;
  }
  return sum / positions.length;
}

/** A folga que faz a perda média do modelo igualar o alvo (a perda cresce com a folga). */
function solveTemp(positions, depthIndex, target) {
  let low = 0.05;
  let high = 80;
  if (expectedLoss(positions, depthIndex, low) >= target) return low;
  if (expectedLoss(positions, depthIndex, high) <= target) return high;
  for (let i = 0; i < 40; i++) {
    const middle = Math.sqrt(low * high);
    if (expectedLoss(positions, depthIndex, middle) < target) low = middle;
    else high = middle;
  }
  return Math.sqrt(low * high);
}

const BINS = [2, 5, 10, 20, 35, Infinity];
const binOf = (loss) => BINS.findIndex((limit) => loss < limit);

// As posições de final são poucas por faixa: cada faixa usa também as das vizinhas.
const positionsFor = (band, phase) => {
  const own = data[band].filter((p) => p.phase === phase);
  if (own.length >= 120) return own;
  const index = BANDS.indexOf(band);
  return [index - 1, index, index + 1].filter((i) => i >= 0 && i < BANDS.length).flatMap((i) => data[BANDS[i]].filter((p) => p.phase === phase));
};

const results = {};
for (const band of BANDS) {
  results[band] = DEPTHS.map((depth, depthIndex) => {
    const temp = {};
    for (const phase of PHASES) temp[phase] = solveTemp(positionsFor(band, phase), depthIndex, human[phase](band));
    // Qualidade: quão provável o modelo acha o lance que o humano jogou de verdade, e o formato dos erros.
    let logLikelihood = 0;
    let counted = 0;
    let agree = 0;
    const modelBins = BINS.map(() => 0);
    const humanBins = BINS.map(() => 0);
    let loss = 0;
    for (const position of data[band]) {
      const probabilities = distribution(position, depthIndex, temp[position.phase]);
      for (let i = 0; i < probabilities.length; i++) {
        modelBins[binOf(position.moves[i].loss)] += probabilities[i];
        loss += probabilities[i] * position.moves[i].loss;
      }
      const index = position.moves.findIndex((move) => move.m === position.played);
      if (index >= 0) {
        logLikelihood += Math.log(Math.max(1e-6, probabilities[index]));
        agree += probabilities[index];
        humanBins[binOf(position.moves[index].loss)] += 1;
        counted += 1;
      }
    }
    const n = data[band].length;
    return {
      depth,
      temp,
      logLikelihood: logLikelihood / counted,
      agree: agree / counted,
      loss: loss / n,
      humanLoss: mean(data[band].filter((p) => p.human !== null).map((p) => p.human)),
      blunder: (modelBins[4] + modelBins[5]) / n,
      humanBlunder: (humanBins[4] + humanBins[5]) / counted,
      shape: modelBins.map((value, i) => Math.abs(value / n - humanBins[i] / counted)).reduce((sum, value) => sum + value, 0),
    };
  });
  console.log(`\nfaixa ${band}`);
  for (const r of results[band]) {
    console.log(
      `  prof ${r.depth}: folga ${PHASES.map((p) => r.temp[p].toFixed(1)).join('/')}  verossim ${r.logLikelihood.toFixed(3)}  acerta o lance humano ${(r.agree * 100).toFixed(1)}%  perda ${r.loss.toFixed(2)} (humano ${r.humanLoss.toFixed(2)})  capivaradas ${(r.blunder * 100).toFixed(1)}% (humano ${(r.humanBlunder * 100).toFixed(1)}%)  formato ${r.shape.toFixed(3)}`,
    );
  }
}

// A profundidade de cada faixa: a que melhor explica os lances humanos, sem deixar a visão diminuir quando o rating sobe.
// Programação dinâmica sobre as faixas, da mais fraca para a mais forte.
let table = DEPTHS.map((_, d) => ({ score: results[BANDS[0]][d].logLikelihood, path: [d] }));
for (const band of BANDS.slice(1)) {
  table = DEPTHS.map((_, d) => {
    let best = null;
    for (let previous = 0; previous <= d; previous++) if (!best || table[previous].score > best.score) best = table[previous];
    return { score: best.score + results[band][d].logLikelihood, path: [...best.path, d] };
  });
}
const chosen = table.reduce((best, entry) => (entry.score > best.score ? entry : best)).path;

const rows = BANDS.map((band, i) => {
  const r = results[band][chosen[i]];
  const round = (value) => Math.round(value * 100) / 100;
  return {
    lichess: band + 100,
    depth: r.depth,
    temp: { open: round(r.temp.open), mid: round(r.temp.mid), end: round(r.temp.end) },
    check: { loss: round(r.loss), humanLoss: round(r.humanLoss), blunder: round(r.blunder), humanBlunder: round(r.humanBlunder), agree: round(r.agree) },
  };
});
console.log('\nescolhido:');
for (const row of rows) console.log(`  ${row.lichess}: prof ${row.depth}, folga ${row.temp.open}/${row.temp.mid}/${row.temp.end}`);

writeFileSync(
  new URL('../src/bots/fit.json', import.meta.url),
  JSON.stringify(
    {
      note: 'Gerado por tools/fit-bots-solve.mjs a partir de partidas de blitz do Lichess. Não editar à mão.',
      positions: Object.fromEntries(BANDS.map((band) => [band, data[band].length])),
      rows,
    },
    null,
    1,
  ),
);
