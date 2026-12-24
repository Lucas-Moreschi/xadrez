// Banco de problemas táticos: uma amostra do banco aberto do Lichess (CC0), dividida em arquivos por faixa de rating.
// Os arquivos ficam em public/puzzles e entram no cache do app, então funcionam sem internet.

export interface Puzzle {
  id: string;
  /** posição antes do lance do adversário que arma o problema */
  fen: string;
  /** lances em UCI: o primeiro é do adversário, os seguintes alternam solução e resposta */
  moves: string[];
  rating: number;
  themes: string[];
}

export interface PuzzleIndex {
  version: number;
  total: number;
  /** faixa (rating inicial, de 200 em 200) -> quantidade e temas */
  bands: Record<string, { count: number; themes: Record<string, number> }>;
  themes: Record<string, number>;
}

type Row = [string, string, string, number, string];

const url = (name: string) => new URL(`puzzles/${name}`, document.baseURI).toString();

let indexPromise: Promise<PuzzleIndex> | null = null;
export function loadIndex(): Promise<PuzzleIndex> {
  indexPromise ??= fetch(url('index.json')).then((response) => {
    if (!response.ok) throw new Error('puzzles');
    return response.json() as Promise<PuzzleIndex>;
  });
  indexPromise.catch(() => (indexPromise = null));
  return indexPromise;
}

const bandCache = new Map<number, Promise<Puzzle[]>>();
export function loadBand(band: number): Promise<Puzzle[]> {
  let promise = bandCache.get(band);
  if (!promise) {
    promise = fetch(url(`b${band}.json`))
      .then((response) => {
        if (!response.ok) throw new Error('puzzles');
        return response.json() as Promise<Row[]>;
      })
      .then((rows) => rows.map(([id, fen, moves, rating, themes]) => ({ id, fen, moves: moves.split(' '), rating, themes: themes.split(' ') })));
    promise.catch(() => bandCache.delete(band));
    bandCache.set(band, promise);
  }
  return promise;
}

export const BAND_SIZE = 200;
export const MIN_BAND = 400;
export const MAX_BAND = 2600;
export const bandOf = (rating: number) => Math.max(MIN_BAND, Math.min(MAX_BAND, Math.floor(rating / BAND_SIZE) * BAND_SIZE));

function shuffle<T>(list: T[], random: () => number): T[] {
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
}

export interface PickOptions {
  /** rating mínimo e máximo */
  rating: [number, number];
  /** qualquer um destes temas serve; vazio aceita todos */
  themes?: readonly string[];
  count: number;
  /** problemas a evitar (já resolvidos há pouco) */
  exclude?: ReadonlySet<string>;
  random?: () => number;
}

/** Sorteia problemas de uma faixa de rating, opcionalmente de certos temas, do mais fácil para o mais difícil. */
export async function pickPuzzles({ rating, themes, count, exclude, random = Math.random }: PickOptions): Promise<Puzzle[]> {
  const bands: number[] = [];
  for (let band = bandOf(rating[0]); band <= bandOf(rating[1] - 1); band += BAND_SIZE) bands.push(band);
  const pools = await Promise.all(bands.map(loadBand));
  const matches = (strict: boolean) =>
    pools
      .flat()
      .filter(
        (puzzle) =>
          (!strict || (puzzle.rating >= rating[0] && puzzle.rating < rating[1])) &&
          (!themes?.length || themes.some((theme) => puzzle.themes.includes(theme))) &&
          !exclude?.has(puzzle.id),
      );
  let pool = matches(true);
  if (pool.length < count) pool = matches(false);
  return shuffle(pool, random)
    .slice(0, count)
    .sort((a, b) => a.rating - b.rating);
}

/** Um problema pelo id (para refazer os que o jogador errou). */
export async function findPuzzle(id: string, rating: number): Promise<Puzzle | undefined> {
  const tried = new Set<number>();
  for (const band of [bandOf(rating), bandOf(rating) - BAND_SIZE, bandOf(rating) + BAND_SIZE]) {
    if (band < MIN_BAND || band > MAX_BAND || tried.has(band)) continue;
    tried.add(band);
    const found = (await loadBand(band)).find((puzzle) => puzzle.id === id);
    if (found) return found;
  }
  return undefined;
}

/** O rating mais próximo do pedido em que existe problema do tema. Alguns só aparecem bem mais para cima. */
export async function nearestBand(theme: string, rating: number): Promise<number | null> {
  const { bands } = await loadIndex();
  const distance = (band: number) => Math.max(0, band - rating, rating - (band + BAND_SIZE));
  const having = Object.keys(bands)
    .map(Number)
    .filter((band) => (bands[band].themes[theme] ?? 0) > 0)
    .sort((a, b) => distance(a) - distance(b));
  return having[0] ?? null;
}
