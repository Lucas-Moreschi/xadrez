import { useEffect, useId, useState, type ReactNode } from 'react';
import { useI18n } from '../i18n';

interface Props {
  head: ReactNode;
  main?: boolean;
  /** há o que mostrar na folha */
  options?: boolean;
  /** fica junto do tabuleiro também no celular */
  extra?: ReactNode;
  children: ReactNode;
}

/**
 * O painel ao lado do tabuleiro nos treinos. No celular o tabuleiro ocupa a tela, que não rola: o cabeçalho sobe para a barra
 * de cima e o resto fica numa folha, aberta pelo botão "Opções". `main`: agora o painel é que importa (escolhas, resultado), então ele toma o lugar do tabuleiro.
 */
export function Painel({ head, main = false, options = true, extra, children }: Props) {
  const { t } = useI18n();
  const id = useId();
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && setOpen(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);
  return (
    <aside className={`panel lesson__panel painel${main ? ' painel--tela' : ''}`}>
      {head}
      {options && !main && (
      <button type="button" className="btn painel__abre" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>
        <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
          <path d="M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01" />
        </svg>
        {t('painel.open')}
      </button>
      )}
      {open && <div className="painel__fundo" onClick={() => setOpen(false)} />}
      <div id={id} className={`painel__folha${open ? ' painel__folha--aberta' : ''}`}>
        <div className="painel__topo">
          <strong>{t('painel.open')}</strong>
          <button type="button" className="btn btn--quiet" onClick={() => setOpen(false)}>
            {t('painel.close')}
          </button>
        </div>
        {children}
      </div>
      {extra && <div className="painel__extra">{extra}</div>}
    </aside>
  );
}
