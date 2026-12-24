// Monta o banco de problemas táticos do app a partir do banco aberto do Lichess (licença CC0).
// Lê o arquivo direto da internet, sem guardá-lo em disco, e sorteia uma amostra equilibrada
// por faixa de rating e por tema. Uso: node tools/build-puzzles.mjs
import { createWriteStream, mkdirSync, writeFileSync } from 'node:fs';
import { remoteLines } from './lib/pzstd.mjs';

const SOURCE = 'https://database.lichess.org/lichess_db_puzzle.csv.zst';
const OUT = new URL('../public/puzzles/', import.meta.url);
const LOG = new URL('./data/puzzles.log', import.meta.url);

const BANDS = [400, 600, 800, 1000, 1200, 1400, 1600, 1800, 2000, 2200, 2400, 2600];
const PER_THEME = 22;
const GENERAL = 380;

// Temas que viram filtro ou exercício de lição. Os demais continuam gravados no problema, só não puxam amostra própria.
const FOCUS = new Set([
  'fork', 'pin', 'skewer', 'discoveredAttack', 'doubleCheck', 'hangingPiece', 'capturingDefender', 'trappedPiece',
  'deflection', 'attraction', 'interference', 'intermezzo', 'xRayAttack', 'clearance', 'sacrifice', 'quietMove',
  'defensiveMove', 'zugzwang', 'promotion', 'underPromotion', 'advancedPawn', 'enPassant', 'castling',
  'attackingF2F7', 'kingsideAttack', 'queensideAttack', 'exposedKing',
  'mateIn1', 'mateIn2', 'mateIn3', 'mateIn4', 'mateIn5',
  'backRankMate', 'smotheredMate', 'anastasiaMate', 'arabianMate', 'bodenMate', 'doubleBishopMate', 'dovetailMate',
  'hookMate', 'killBoxMate', 'vukovicMate', 'balestraMate', 'blindSwineMate', 'cornerMate', 'epauletteMate',
  'swallowstailMate', 'triangleMate', 'operaMate', 'pillsburysMate', 'morphysMate', 'grecosMate', 'lolliMate',
  'pawnEndgame', 'rookEndgame', 'bishopEndgame', 'knightEndgame', 'queenEndgame', 'queenRookEndgame',
  'opening', 'middlegame', 'endgame', 'oneMove', 'short', 'long', 'veryLong', 'equality',
]);

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const random = mulberry32(20261224);

/** Amostragem por reservatório: no fim, cada item visto teve a mesma chance de ficar. */
class Reservoir {
  constructor(size) {
    this.size = size;
    this.seen = 0;
    this.items = [];
  }
  offer(item) {
    this.seen++;
    if (this.items.length < this.size) this.items.push(item);
    else {
      const j = Math.floor(random() * this.seen);
      if (j < this.size) this.items[j] = item;
    }
  }
}

const bandOf = (rating) => {
  let band = BANDS[0];
  for (const lo of BANDS) if (rating >= lo) band = lo;
  return band;
};

mkdirSync(OUT, { recursive: true });
mkdirSync(new URL('./data/', import.meta.url), { recursive: true });
const log = createWriteStream(LOG);
const say = (text) => {
  log.write(`${new Date().toISOString()} ${text}\n`);
  console.log(text);
};

const reservoirs = new Map(); // "banda|tema" -> Reservoir
const themeTotals = new Map();
const pool = (key, size) => {
  let r = reservoirs.get(key);
  if (!r) reservoirs.set(key, (r = new Reservoir(size)));
  return r;
};

say(`baixando ${SOURCE}`);
const lines = remoteLines(SOURCE);

let read = 0;
let kept = 0;
for await (const line of lines) {
  read++;
  if (read === 1) continue; // cabeçalho
  // PuzzleId,FEN,Moves,Rating,RatingDeviation,Popularity,NbPlays,Themes,GameUrl,OpeningTags
  const cols = line.split(',');
  if (cols.length < 8) continue;
  const rating = Number(cols[3]);
  const deviation = Number(cols[4]);
  const popularity = Number(cols[5]);
  const plays = Number(cols[6]);
  if (!(rating > 0) || deviation > 95 || popularity < 85 || plays < 400) continue;
  const moves = cols[2];
  const moveCount = moves.split(' ').length;
  if (moveCount < 2 || moveCount > 12) continue;
  const themes = cols[7];
  const puzzle = [cols[0], cols[1], moves, rating, themes];
  kept++;
  const band = bandOf(rating);
  pool(`${band}|*`, GENERAL).offer(puzzle);
  for (const theme of themes.split(' ')) {
    themeTotals.set(theme, (themeTotals.get(theme) ?? 0) + 1);
    if (FOCUS.has(theme)) pool(`${band}|${theme}`, PER_THEME).offer(puzzle);
  }
  if (read % 500000 === 0) say(`${read} linhas lidas, ${kept} aproveitáveis`);
}
say(`fim: ${read} linhas, ${kept} aproveitáveis`);

const index = { version: 1, source: 'Lichess puzzle database (CC0)', bands: {}, themes: {} };
let total = 0;
for (const band of BANDS) {
  const byId = new Map();
  for (const [key, reservoir] of reservoirs) {
    if (!key.startsWith(`${band}|`)) continue;
    for (const puzzle of reservoir.items) byId.set(puzzle[0], puzzle);
  }
  const puzzles = [...byId.values()].sort((a, b) => a[3] - b[3]);
  total += puzzles.length;
  const counts = {};
  for (const puzzle of puzzles) for (const theme of puzzle[4].split(' ')) counts[theme] = (counts[theme] ?? 0) + 1;
  index.bands[band] = { count: puzzles.length, themes: counts };
  for (const [theme, n] of Object.entries(counts)) index.themes[theme] = (index.themes[theme] ?? 0) + n;
  writeFileSync(new URL(`b${band}.json`, OUT), JSON.stringify(puzzles));
}
index.total = total;
writeFileSync(new URL('index.json', OUT), JSON.stringify(index));
writeFileSync(new URL('./data/puzzle-themes.json', import.meta.url), JSON.stringify(Object.fromEntries([...themeTotals].sort((a, b) => b[1] - a[1])), null, 1));
say(`gravados ${total} problemas em ${BANDS.length} faixas`);
log.end();
