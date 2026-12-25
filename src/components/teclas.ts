import { useEffect, useRef } from 'react';

/** Atalhos de teclado da tela. `act` devolve se usou a tecla; quem está escrevendo ou mexendo num controle não é interrompido. */
export function useKeys(act: (key: string) => boolean): void {
  const latest = useRef(act);
  latest.current = act;
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.repeat || event.ctrlKey || event.metaKey || event.altKey) return;
      // no tabuleiro percorrido pelo teclado, as setas andam entre as casas
      if (event.target instanceof HTMLElement && event.target.closest('input, textarea, select, [role="grid"], [role="tablist"], [role="slider"], dialog')) return;
      if (latest.current(event.key)) event.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}
