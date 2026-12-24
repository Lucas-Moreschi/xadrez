import { useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';

export interface Tab {
  id: string;
  label: string;
  content: ReactNode;
}

/** Uma parte da tela por vez, para caber sem rolar. Setas trocam de aba, como o leitor de tela espera. */
export function Tabs({ tabs, label }: { tabs: readonly Tab[]; label: string }) {
  const [open, setOpen] = useState(tabs[0].id);
  const base = useId();
  const list = useRef<HTMLDivElement>(null);
  const index = Math.max(0, tabs.findIndex((tab) => tab.id === open));

  const onKeyDown = (event: KeyboardEvent) => {
    const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
    if (!step) return;
    event.preventDefault();
    const next = (index + step + tabs.length) % tabs.length;
    setOpen(tabs[next].id);
    (list.current?.children[next] as HTMLElement).focus();
  };

  return (
    <>
      <div ref={list} className="abas" role="tablist" aria-label={label} onKeyDown={onKeyDown}>
        {tabs.map((tab, i) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            id={`${base}${tab.id}`}
            className="abas__aba"
            aria-selected={i === index}
            aria-controls={`${base}painel`}
            tabIndex={i === index ? 0 : -1}
            onClick={() => setOpen(tab.id)}
          >
            {tab.label}
          </button>
        ))}
      </div>
      <div key={tabs[index].id} id={`${base}painel`} className="abas__painel" role="tabpanel" aria-labelledby={`${base}${tabs[index].id}`}>
        {tabs[index].content}
      </div>
    </>
  );
}
