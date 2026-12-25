import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { Lang } from '../chess/notation';

export type AppTheme = 'auto' | 'light' | 'dark';
export type BoardTheme = 'indigo' | 'green' | 'wood';

export interface Settings {
  lang: Lang;
  /** claro, escuro ou o que o aparelho estiver usando */
  theme: AppTheme;
  boardTheme: BoardTheme;
  sound: boolean;
  /** explosão do lance brilhante e parecidos */
  effects: boolean;
  coordinates: boolean;
  /** a voz das lições segue sozinha a cada passo, depois do primeiro "Ouvir" */
  voiceAuto: boolean;
  /** já tocou em "Ouvir" alguma vez: antes disso a voz nunca começa sozinha */
  heard: boolean;
  /** 1 é a velocidade em que foi gravada */
  voiceSpeed: number;
  /** já marcou casas arrastando: a dica some */
  swept: boolean;
  /** versão do visual: quem vem do anterior passa para o tabuleiro de madeira uma vez */
  look: number;
}

const LOOK = 2;

const STORAGE_KEY = 'xadrez.ajustes';

function detectLang(): Lang {
  return navigator.language.toLowerCase().startsWith('pt') ? 'pt' : 'en';
}

function load(): Settings {
  const defaults: Settings = { lang: detectLang(), theme: 'auto', boardTheme: 'wood', sound: true, effects: true, coordinates: true, voiceAuto: true, heard: false, voiceSpeed: 1, swept: false, look: LOOK };
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaults;
    const saved = JSON.parse(raw) as Partial<Settings>;
    // Antes de `heard`, o toque automático vinha desligado para todo mundo: aquele "desligado" não foi escolha de ninguém.
    const voice = saved.heard === undefined ? { voiceAuto: true, heard: saved.voiceAuto === true } : {};
    return { ...defaults, ...saved, ...voice, ...(saved.look === LOOK ? {} : { boardTheme: 'wood', look: LOOK }) };
  } catch {
    return defaults;
  }
}

interface SettingsContextValue {
  settings: Settings;
  update: (patch: Partial<Settings>) => void;
}

const SettingsContext = createContext<SettingsContextValue | null>(null);

export function SettingsProvider({ children }: { children: ReactNode }) {
  const [settings, setSettings] = useState(load);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
    } catch {
      // sem armazenamento: os ajustes valem só nesta sessão
    }
    document.documentElement.lang = settings.lang === 'pt' ? 'pt-BR' : 'en';
    document.documentElement.dataset.board = settings.boardTheme;
    document.documentElement.dataset.theme = settings.theme;
    // a barra do navegador acompanha o fundo da página
    const device = window.matchMedia('(prefers-color-scheme: dark)');
    const paint = () => {
      const dark = settings.theme === 'dark' || (settings.theme === 'auto' && device.matches);
      document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#0b1d17' : '#133d30');
    };
    paint();
    device.addEventListener('change', paint);
    return () => device.removeEventListener('change', paint);
  }, [settings]);

  const update = useCallback((patch: Partial<Settings>) => setSettings((current) => ({ ...current, ...patch })), []);
  const value = useMemo(() => ({ settings, update }), [settings, update]);
  return <SettingsContext.Provider value={value}>{children}</SettingsContext.Provider>;
}

export function useSettings(): SettingsContextValue {
  const value = useContext(SettingsContext);
  if (!value) throw new Error('useSettings fora do SettingsProvider');
  return value;
}
