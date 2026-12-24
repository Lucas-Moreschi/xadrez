// Onde a pessoa parou numa aula, prova ou teste. Fica só neste aparelho: ao terminar, some.

export interface Parked {
  /** próximo passo a fazer */
  index: number;
  results: boolean[];
  /** quantos passos havia; se o conteúdo mudou de tamanho, o ponto guardado não vale mais */
  total: number;
  at: number;
  /** semente do sorteio das perguntas; quem parou antes de haver sorteio não tem */
  seed?: number;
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

export function park(id: string, index: number, results: readonly boolean[], total: number, seed?: number): void {
  store({ ...load(), [id]: { index, results: [...results], total, at: Date.now(), ...(seed ? { seed } : {}) } });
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

/** A aula ou prova deixada pela metade mais recente. */
export function halfway(): { lesson: string; part: 'aula' | 'prova'; index: number; total: number } | undefined {
  const [id, last] =
    Object.entries(load())
      .filter(([name, value]) => /^(aula|prova):/.test(name) && value.index > 0 && value.index < value.total)
      .sort((a, b) => b[1].at - a[1].at)[0] ?? [];
  if (!id || !last) return undefined;
  const [part, lesson] = id.split(':');
  return { lesson, part: part as 'aula' | 'prova', index: last.index, total: last.total };
}
