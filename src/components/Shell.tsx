import { useEffect, useState, type ReactNode } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import { useI18n, type MessageKey } from '../i18n';
import { useProfile } from '../storage/profile';
import { AreaHelp, areaOf, markHelpSeen, seenHelp } from './AreaHelp';
import { Avatar } from './Avatar';

const icons: Record<string, ReactNode> = {
  play: (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <rect x="3" y="3" width="9" height="9" rx="1.5" fill="currentColor" opacity=".45" />
      <rect x="12" y="3" width="9" height="9" rx="1.5" fill="currentColor" />
      <rect x="3" y="12" width="9" height="9" rx="1.5" fill="currentColor" />
      <rect x="12" y="12" width="9" height="9" rx="1.5" fill="currentColor" opacity=".45" />
    </svg>
  ),
  games: (
    <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round">
      <path d="M5 6h14M5 12h14M5 18h9" />
    </svg>
  ),
  home: (
    <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
      <path d="M4 11l8-7 8 7v8a1 1 0 0 1-1 1h-4v-6h-6v6H5a1 1 0 0 1-1-1z" />
    </svg>
  ),
  learn: (
    <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
      <path d="M4 5.5C6.5 4.5 9.5 4.5 12 6c2.5-1.5 5.5-1.5 8-.5V18c-2.5-1-5.5-1-8 .5-2.5-1.5-5.5-1.5-8-.5zM12 6v12.5" />
    </svg>
  ),
  train: (
    <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round">
      <circle cx="12" cy="12" r="8" />
      <circle cx="12" cy="12" r="3.5" />
      <path d="M12 2v3M12 19v3M2 12h3M19 12h3" />
    </svg>
  ),
  progress: (
    <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
      <path d="M4 19h16M6 15l4-4 3 3 5-7" />
    </svg>
  ),
  settings: (
    <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round">
      <path d="M4 7h9M17 7h3M4 17h3M11 17h9" />
      <circle cx="15" cy="7" r="2" />
      <circle cx="9" cy="17" r="2" />
    </svg>
  ),
};

interface NavItem {
  to: string;
  label: MessageKey;
  icon: string;
  end?: boolean;
  /** outros endereços que também acendem este item */
  also?: string[];
}

const links: NavItem[] = [
  { to: '/', label: 'nav.home', icon: 'home', end: true },
  { to: '/aprender', label: 'nav.learn', icon: 'learn' },
  { to: '/treinar', label: 'nav.train', icon: 'train' },
  { to: '/jogar', label: 'nav.play', icon: 'play' },
  { to: '/partidas', label: 'nav.analyze', icon: 'games', also: ['/analise'] },
  { to: '/evoluir', label: 'nav.progress', icon: 'progress' },
];

/** Moldura do app: barra no topo com o nome de cada área; no celular as áreas descem para a base da tela. */
export function Shell({ children }: { children: ReactNode }) {
  const { t } = useI18n();
  const { pathname } = useLocation();
  const { avatar } = useProfile();
  const name = t('app.name');
  const area = areaOf(pathname);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    document.title = name;
  }, [name]);
  // Cada tela se explica sozinha na primeira visita.
  useEffect(() => setOpen(area !== undefined && !seenHelp().includes(area.id)), [area]);

  if (pathname === '/bem-vindo') return <main>{children}</main>;

  const close = () => {
    if (area) markHelpSeen(area.id);
    setOpen(false);
  };
  return (
    <div className={`shell shell--nav${/^\/(analise|partidas\/)/.test(pathname) ? ' shell--clara' : ''}`}>
      <header className="topbar">
        <Link className="brand" to="/">
          {name}
        </Link>
        <nav className="nav" aria-label={t('nav.areas')}>
          <ul className="nav__links">
            {links.map((link) => (
              <li key={link.to}>
                <NavLink
                  to={link.to}
                  end={link.end}
                  className={({ isActive }) => `nav__link${isActive || link.also?.some((path) => pathname.startsWith(path)) ? ' active' : ''}`}
                >
                  {icons[link.icon]}
                  <span>{t(link.label)}</span>
                </NavLink>
              </li>
            ))}
          </ul>
        </nav>
        {area && (
          <button type="button" className="topbar__item topbar__help" aria-expanded={open} onClick={() => (open ? close() : setOpen(true))}>
            {t('help.button')}
          </button>
        )}
        <NavLink className="topbar__item" to="/ajustes" aria-label={t('nav.settings')} title={t('nav.settings')}>
          {icons.settings}
        </NavLink>
        <NavLink className="topbar__item" to="/perfil" aria-label={t('profile.title')} title={t('profile.title')}>
          <Avatar avatar={avatar} size={34} />
        </NavLink>
      </header>
      <main className="shell__main">
        {area && open && <AreaHelp area={area} onClose={close} />}
        {children}
      </main>
    </div>
  );
}
