import { useSyncExternalStore } from 'react';

// Falta de espaço e proteção dos dados. O navegador pode apagar o que um site guarda quando o aparelho enche;
// pedir armazenamento persistente evita isso.

let full = false;
const listeners = new Set<() => void>();
const set = (value: boolean) => {
  if (full === value) return;
  full = value;
  for (const listener of [...listeners]) listener();
};

export const isFull = (error: unknown): boolean => (error as { name?: string } | null)?.name === 'QuotaExceededError';

/** Toda gravação passa por aqui: se faltou espaço, o app avisa; se voltou a caber, o aviso some. */
export async function watched<T>(work: Promise<T>): Promise<T> {
  try {
    const result = await work;
    set(false);
    return result;
  } catch (error) {
    if (isFull(error)) set(true);
    throw error;
  }
}

export const useStorageFull = (): boolean =>
  useSyncExternalStore(
    (listener) => (listeners.add(listener), () => listeners.delete(listener)),
    () => full,
  );

let asked = false;
/** Pede ao navegador para não apagar os dados sozinho. Só depois que a pessoa tem algo a perder, e uma vez por visita. */
export function protectData(): void {
  if (asked || typeof navigator === 'undefined' || !navigator.storage?.persist) return;
  asked = true;
  void navigator.storage
    .persisted()
    .then((already) => already || navigator.storage.persist())
    .catch(() => undefined);
}
