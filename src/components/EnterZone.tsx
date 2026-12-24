import { useEffect, useRef, type ReactNode } from 'react';

/**
 * Enter e espaço acionam o botão principal (.btn--primary) desta área, que mostra "Enter" ao lado do nome.
 * Usa a tecla em vez de pôr o foco no botão: o foco automático fazia a página rolar sozinha.
 */
export function EnterZone({ className, children }: { className: string; children: ReactNode }) {
  const area = useRef<HTMLDivElement>(null);
  const shown = useRef<Element | null>(null);
  const primary = () => area.current?.querySelector<HTMLElement>('button.btn--primary:not(:disabled), a.btn--primary') ?? null;

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.key !== 'Enter' && event.key !== ' ') || event.repeat || event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
      const button = primary();
      const focused = document.activeElement;
      if (!button || focused === button) return;
      // Título ou enunciado (tabindex -1) só recebe o foco para ser lido: ali a tecla continua valendo para o botão.
      // Quem está escrevendo ou andando com Tab por outro botão continua no controle da tecla.
      if (focused && focused !== document.body && focused.getAttribute('tabindex') !== '-1' && focused.matches('input, textarea, select, [contenteditable], :focus-visible')) return;
      event.preventDefault();
      button.click();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // No celular o botão novo pode nascer atrás do menu de baixo: só nesse caso a página anda até ele.
  useEffect(() => {
    const button = primary();
    if (button === shown.current) return;
    const first = shown.current === null && button !== null;
    shown.current = button;
    if (first && className.includes('movebar')) {
      button.scrollIntoView({ block: 'nearest', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    }
  });

  return (
    <div ref={area} className={`${className} enter`}>
      {children}
    </div>
  );
}
