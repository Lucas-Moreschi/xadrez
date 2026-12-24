import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { Link, NavLink, NavigationType, useLocation, useNavigationType } from 'react-router-dom';
import { useI18n, type MessageKey } from '../i18n';
import { useProfile } from '../storage/profile';
import { AreaHelp, areaOf } from './AreaHelp';
import { Avatar } from './Avatar';
import { arrive } from './motion';
import { Boundary } from './Rescue';

const icons: Record<string, ReactNode> = {
  play: (
    <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinejoin="round">
      <rect x="4" y="4" width="16" height="16" rx="1" />
      <path d="M12 4v16M4 12h16" />
    </svg>
  ),
  pin: (
    <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
      <path d="M9 4h6l-1 6 3 3v2H7v-2l3-3zM12 15v5" />
    </svg>
  ),
  back: (
    <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M14.5 5.5L8 12l6.5 6.5" />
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

const PIN_KEY = 'xadrez.barra';
/** áreas cuja ajuda já foi oferecida */
const SEEN_KEY = 'xadrez.ajudas';
const readSeen = (): string[] => {
  try {
    const seen = JSON.parse(localStorage.getItem(SEEN_KEY) ?? '[]') as unknown;
    return Array.isArray(seen) ? seen : [];
  } catch {
    return [];
  }
};
// Traz o curso inteiro junto: carrega depois, sem atrasar a primeira tela.

const AchievementToast = lazy(() => import('./AchievementToast'));

/** Sem escolha feita, começa fixa quando a janela tem largura para ela e para o tabuleiro. */
function readPinned(): boolean {
  try {
    const saved = localStorage.getItem(PIN_KEY);
    if (saved) return saved === '1';
  } catch {
    // sem armazenamento
  }
  return window.innerWidth >= 1280;
}

/** Telas com tabuleiro: no celular a barra de baixo sai da frente. */
const FOCUS = /^\/(aprender|treinar|partidas)\/.|^\/(analise|jogar)/;

const indexOf = (pathname: string) => links.findIndex((link) => (link.end ? pathname === link.to : [link.to, ...(link.also ?? [])].some((path) => pathname.startsWith(path))));

/** Moldura do app: barra de madeira à esquerda com as áreas; no celular ela desce para a base da tela. */
export function Shell({ children }: { children: ReactNode }) {
  const { t } = useI18n();
  const { pathname } = useLocation();
  const type = useNavigationType();
  const { avatar, name: person } = useProfile();
  const name = t('app.name');
  const area = areaOf(pathname);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    document.title = name;
  }, [name]);
  useEffect(() => setOpen(false), [pathname]);
  // Na primeira visita a cada área, o botão de ajuda se apresenta. Sair da tela já conta como visto.
  const [fresh, setFresh] = useState(false);
  const areaId = area?.id;
  useEffect(() => {
    const seen = readSeen();
    setFresh(Boolean(areaId) && !seen.includes(areaId!));
    if (!areaId || seen.includes(areaId)) return;
    try {
      localStorage.setItem(SEEN_KEY, JSON.stringify([...seen, areaId]));
    } catch {
      // sem armazenamento: só aparece de novo
    }
    const timer = window.setTimeout(() => setFresh(false), 6000);
    return () => window.clearTimeout(timer);
  }, [areaId]);

  // Fixa, a barra ocupa o lugar dela em todas as telas. Solta, fica só a faixa de ícones, que abre por cima com o mouse.
  const [pinned, setPinned] = useState(readPinned);
  const pin = () => {
    setPinned(!pinned);
    try {
      localStorage.setItem(PIN_KEY, pinned ? '0' : '1');
    } catch {
      // sem armazenamento: a escolha vale até fechar
    }
  };

  // A tela nova chega de baixo quando se desce no menu, e de cima quando se sobe.
  const index = indexOf(pathname);
  const [trip, setTrip] = useState({ index, way: 1 });
  if (index !== trip.index) setTrip({ index, way: index >= trip.index ? 1 : -1 });

  const main = useRef<HTMLElement>(null);
  const first = useRef(true);
  useLayoutEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    // Voltar e avançar guardam a altura em que a pessoa estava; tela nova começa do topo.
    if (type !== NavigationType.Pop) window.scrollTo(0, 0);
    if (main.current) arrive(main.current);
  }, [pathname]); // eslint-disable-line react-hooks/exhaustive-deps

  if (pathname === '/bem-vindo') return <main>{children}</main>;

  const focus = FOCUS.test(pathname);
  const parent = /^\/(aprender|treinar|partidas)\/./.test(pathname) ? links[index] : undefined;
  return (
    <div
      className={`shell${focus ? ' shell--foco' : ''}${pinned ? '' : ' shell--curta'}${area ? ' shell--ajuda' : ''}${/^\/(analise|partidas\/)/.test(pathname) ? ' shell--clara' : ''}`}
      style={{ '--i': Math.max(0, index), '--rumo': trip.way } as CSSProperties}
    >
      <header className="lado">
        {parent && (
          <Link className="lado__volta" to={parent.to}>
            {icons.back}
            {t(parent.label)}
          </Link>
        )}
        <Link className={`brand${parent ? ' brand--troca' : ''}`} to="/">
          {name}
        </Link>
        <button type="button" className="lado__fixar" aria-pressed={pinned} aria-label={t('nav.pin')} title={t(pinned ? 'nav.unpin' : 'nav.pin')} onClick={pin}>
          {icons.pin}
        </button>
        <nav className="nav" aria-label={t('nav.areas')}>
          <span className={`nav__marca${index < 0 ? ' nav__marca--fora' : ''}`} aria-hidden="true" />
          <ul className="nav__links">
            {links.map((link, i) => (
              <li key={link.to}>
                <NavLink to={link.to} end={link.end} title={pinned ? undefined : t(link.label)} className={`lado__item${i === index ? ' active' : ''}`}>
                  {icons[link.icon]}
                  <span>{t(link.label)}</span>
                </NavLink>
              </li>
            ))}
          </ul>
        </nav>
        <div className="lado__pe">
          <NavLink className="lado__item" to="/ajustes" title={t('nav.settings')}>
            {icons.settings}
            <span>{t('nav.settings')}</span>
          </NavLink>
          <NavLink className="lado__item" to="/perfil" title={t('profile.title')}>
            <Avatar avatar={avatar} size={32} />
            <span>{person || t('profile.title')}</span>
          </NavLink>
        </div>
      </header>
      {area && (
        <button type="button" className="duvida" aria-haspopup="dialog" aria-label={t('help.button')} title={t('help.button')} onClick={() => (setOpen(true), setFresh(false))}>
          ?
          {fresh && <span className="duvida__nova">{t('help.first')}</span>}
        </button>
      )}
      <main ref={main} className="shell__main">
        {area && open && <AreaHelp area={area} onClose={() => setOpen(false)} />}
        {children}
      </main>
      <Boundary fallback={null}>
        <Suspense>
          <AchievementToast />
        </Suspense>
      </Boundary>
    </div>
  );
}
