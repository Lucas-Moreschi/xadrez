import { useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';

export interface Tab {
  id: string;
  label: string;
  content: ReactNode;
}

/** Uma parte da tela por vez, para caber sem rolar. Setas trocam de aba, como o leitor de tela espera. */
export function Tabs({ tabs, label, keep = false }: { tabs: readonly Tab[]; label: string; /** mantém as abas fechadas montadas, para não perder uma conversa ou um texto digitado */ keep?: boolean }) {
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
            aria-controls={`${base}painel${keep ? tab.id : ''}`}
            tabIndex={i === index ? 0 : -1}
            onClick={(event) => {
              setOpen(tab.id);
              event.currentTarget.scrollIntoView({ block: 'nearest', inline: 'nearest' });
            }}
          >
            {tab.label}
          </button>
        ))}
      </div>
      {keep ? (
        tabs.map((tab, i) => (
          <div key={tab.id} id={`${base}painel${tab.id}`} className="abas__painel" role="tabpanel" aria-labelledby={`${base}${tab.id}`} hidden={i !== index}>
            {tab.content}
          </div>
        ))
      ) : (
        <div key={tabs[index].id} id={`${base}painel`} className="abas__painel" role="tabpanel" aria-labelledby={`${base}${tabs[index].id}`}>
          {tabs[index].content}
        </div>
      )}
    </>
  );
}
