import { useSyncExternalStore } from 'react';
import type { TimeCategory } from '../chess/clock';
import { getData, putData } from './data';

/** Um rating e em quantas partidas (ou problemas) ele se apoia. */
export interface Rating {
  r: number;
  n: number;
}

export type Rhythm = Exclude<TimeCategory, 'none'>;

/** Meta de rating no Chess.com; o site não separa partidas clássicas. */
export type GoalRhythm = Exclude<Rhythm, 'classical'>;

export const AVATAR_PIECES = ['pawn', 'knight', 'bishop', 'rook', 'queen', 'king'] as const;
export const AVATAR_COLORS = ['green', 'purple', 'blue', 'black'] as const;
export interface Avatar {
  piece: (typeof AVATAR_PIECES)[number];
  color: (typeof AVATAR_COLORS)[number];
}

/** Tudo o que o app sabe sobre o jogador, além das partidas e do progresso lição a lição. */
export interface Profile {
  name: string;
  avatar: Avatar;
  goal: { rhythm: GoalRhythm; rating: number };
  /** usuário no Chess.com e no Lichess, para importar partidas e ancorar o rating dos bots */
  chesscom: string;
  lichess: string;
  /** false: não buscar partidas novas desses sites sozinho */
  autoImport?: boolean;
  /** ratings no Chess.com lidos pela API pública, e quando foram lidos */
  siteRatings?: { bullet?: number; blitz?: number; rapid?: number; at: number };
  /** rating de problemas táticos */
  puzzle: Rating;
  /** rating contra os bots, por ritmo; partidas sem relógio contam como rápidas */
  bots: Record<Rhythm, Rating>;
  /** já passou pelas boas-vindas (ou dispensou) */
  onboarded?: boolean;
  /** por que quer aprender, respondido nas boas-vindas */
  motive?: 'friends' | 'rating' | 'fun';
  /** nível do currículo em que o teste de nivelamento colocou o jogador (null: ainda não fez) */
  placedLevel: number | null;
  /** minutos por dia que o jogador quer estudar */
  minutesPerDay: number;
  streak: { days: number; best: number; last: string };
  /** conquistas: nome -> quando foi obtida */
  achievements: Record<string, number>;
}

export const DEFAULT_PROFILE: Profile = {
  name: '',
  avatar: { piece: 'knight', color: 'green' },
  goal: { rhythm: 'blitz', rating: 2000 },
  chesscom: '',
  lichess: '',
  puzzle: { r: 600, n: 0 },
  bots: { bullet: { r: 600, n: 0 }, blitz: { r: 600, n: 0 }, rapid: { r: 600, n: 0 }, classical: { r: 600, n: 0 } },
  placedLevel: null,
  minutesPerDay: 30,
  streak: { days: 0, best: 0, last: '' },
  achievements: {},
};

let current: Profile = DEFAULT_PROFILE;
let loaded = false;
const listeners = new Set<() => void>();
const emit = () => {
  for (const listener of [...listeners]) listener();
};

export async function loadProfile(): Promise<Profile> {
  if (!loaded) {
    const saved = await getData<Partial<Profile>>('profile', 'me').catch(() => undefined);
    current = { ...DEFAULT_PROFILE, ...saved, bots: { ...DEFAULT_PROFILE.bots, ...saved?.bots } };
    loaded = true;
    emit();
  }
  return current;
}

/** Recarrega do banco (depois de sincronizar com outro aparelho). */
export async function reloadProfile(): Promise<Profile> {
  loaded = false;
  return loadProfile();
}

export async function updateProfile(change: Partial<Profile> | ((profile: Profile) => Partial<Profile>)): Promise<Profile> {
  await loadProfile();
  // Ler `current` só depois da espera: duas mudanças seguidas não podem partir da mesma foto antiga.
  current = { ...current, ...(typeof change === 'function' ? change(current) : change) };
  emit();
  await putData('profile', 'me', current);
  return current;
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  void loadProfile();
  return () => listeners.delete(listener);
};

export function useProfile(): Profile {
  return useSyncExternalStore(subscribe, () => current);
}
