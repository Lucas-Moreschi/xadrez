import { useEffect, useRef, type ReactNode } from 'react';

/** Botão que guarda as ações pouco usadas num menu. Fecha ao escolher, ao clicar fora e com Esc. */
export function More({ label, name, className = '', stay = false, children }: { label: ReactNode; /** nome lido em voz alta, quando o rótulo é um ícone */ name?: string; className?: string; /** continua aberto depois de um toque: menu de chaves liga e desliga */ stay?: boolean; children: ReactNode }) {
  const menu = useRef<HTMLDetailsElement>(null);

  useEffect(() => {
    const close = () => menu.current?.removeAttribute('open');
    const onDown = (event: PointerEvent) => {
      if (!menu.current?.contains(event.target as Node)) close();
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || !menu.current?.open) return;
      close();
      menu.current.querySelector('summary')?.focus();
    };
    window.addEventListener('pointerdown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('pointerdown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, []);

  return (
    <details ref={menu} className={`mais ${className}`}>
      <summary className="btn" aria-label={name} title={name}>{label}</summary>
      <div className="mais__lista" onClick={() => !stay && menu.current?.removeAttribute('open')}>
        {children}
      </div>
    </details>
  );
}
