// Onde a pessoa parou numa aula, prova ou teste. Fica só neste aparelho: ao terminar, some.

export interface Parked {
  /** próximo passo a fazer */
  index: number;
  results: boolean[];
  /** quantos passos havia; se o conteúdo mudou de tamanho, o ponto guardado não vale mais */
  total: number;
  at: number;
}

const KEY = 'xadrez.parada';
const KEEP = 14 * 24 * 60 * 60 * 1000;

function load(): Record<string, Parked> {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, Parked> | null;
    return Object.fromEntries(Object.entries(saved ?? {}).filter(([, value]) => Date.now() - value.at < KEEP));
  } catch {
    return {};
  }
}

function store(all: Record<string, Parked>): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(all));
  } catch {
    // sem espaço no navegador: só não dá para retomar
  }
}

export function park(id: string, index: number, results: readonly boolean[], total: number): void {
  store({ ...load(), [id]: { index, results: [...results], total, at: Date.now() } });
}

export function parked(id: string, total: number): Parked | null {
  const found = load()[id];
  return found && found.total === total && found.index < total ? found : null;
}

export function unpark(...ids: string[]): void {
  const all = load();
  for (const id of ids) delete all[id];
  store(all);
}
