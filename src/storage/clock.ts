// Hora certa para carimbar as mudanças. Se o relógio do aparelho estiver errado, usa a diferença para a hora do servidor.

const KEY = 'xadrez.relogio';
/** diferença pequena é só demora da rede */
const TOLERANCE = 60_000;

let offset: number | null = null;

function readOffset(): number {
  try {
    const saved = Number(localStorage.getItem(KEY));
    return Number.isFinite(saved) ? saved : 0;
  } catch {
    return 0;
  }
}

export const correctNow = (): number => Date.now() + (offset ??= readOffset());

/** Compara com a hora que o servidor mandou, medida entre `sent` e `received` neste aparelho. */
export function setServerTime(server: number, sent: number, received: number): void {
  const difference = Math.round(server - (sent + received) / 2);
  offset = Math.abs(difference) > TOLERANCE ? difference : 0;
  try {
    if (offset) localStorage.setItem(KEY, String(offset));
    else localStorage.removeItem(KEY);
  } catch {
    // sem armazenamento: vale até fechar
  }
}
