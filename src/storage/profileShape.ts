import type { TimeCategory } from '../chess/clock';

// O formato do perfil, sem banco nem tela, para também servir a quem junta e confere dados.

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
  /** false: não aparecer no ranking do grupo */
  ranking?: boolean;
  /** ratings no Chess.com lidos pela API pública, e quando foram lidos */
  siteRatings?: { bullet?: number; blitz?: number; rapid?: number; at: number };
  /** rating de problemas táticos */
  puzzle: Rating;
  /** rating contra os bots, por ritmo */
  bots: Record<Rhythm, Rating>;
  /** pontuação das partidas sem relógio contra bots, à parte das Rápidas (ausente até a primeira) */
  untimed?: Rating;
  /** já passou pelas boas-vindas (ou dispensou) */
  onboarded?: boolean;
  /** por que quer aprender, respondido nas boas-vindas */
  motive?: 'friends' | 'rating' | 'fun';
  /** disse nas boas-vindas que sabe as regras: no nível 0, começa pelas lições sobre não perder peças */
  knowsRules?: boolean;
  /** nível do currículo em que o teste de nivelamento colocou o jogador (null: ainda não fez) */
  placedLevel: number | null;
  /** minutos por dia que o jogador quer estudar */
  minutesPerDay: number;
  streak: { days: number; best: number; last: string };
  /** conquistas: nome -> quando foi obtida */
  achievements: Record<string, number>;
}

export const RHYTHMS: readonly Rhythm[] = ['bullet', 'blitz', 'rapid', 'classical'];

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

export const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
export const isNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

/**
 * Perfil em que dá para confiar, venha de onde vier (banco, outro aparelho, cópia de segurança):
 * o que falta ou está estragado fica com o valor padrão, e o resto do perfil não se perde.
 */
export function cleanProfile(raw: unknown): Profile {
  const saved = isRecord(raw) ? raw : {};
  const base = DEFAULT_PROFILE;
  const text = (value: unknown, max: number) => (typeof value === 'string' ? value.slice(0, max) : '');
  const rating = (value: unknown): Rating => (isRecord(value) && isNumber(value.r) && isNumber(value.n) ? { r: value.r, n: value.n } : base.puzzle);
  const flag = (value: unknown) => (typeof value === 'boolean' ? value : undefined);
  const avatar = isRecord(saved.avatar) ? saved.avatar : {};
  const goal = isRecord(saved.goal) ? saved.goal : {};
  const bots = isRecord(saved.bots) ? saved.bots : {};
  const streak = isRecord(saved.streak) ? saved.streak : {};
  const site = isRecord(saved.siteRatings) && isNumber(saved.siteRatings.at) ? saved.siteRatings : undefined;
  const elo = (value: unknown) => (isNumber(value) ? value : undefined);
  const clean: Profile = {
    // Campos que esta versão não conhece ficam como vieram: outro aparelho pode ter uma versão mais nova.
    ...(saved as object),
    name: text(saved.name, 60),
    avatar: {
      piece: AVATAR_PIECES.find((piece) => piece === avatar.piece) ?? base.avatar.piece,
      color: AVATAR_COLORS.find((color) => color === avatar.color) ?? base.avatar.color,
    },
    goal: {
      rhythm: (['bullet', 'blitz', 'rapid'] as const).find((rhythm) => rhythm === goal.rhythm) ?? base.goal.rhythm,
      rating: isNumber(goal.rating) ? goal.rating : base.goal.rating,
    },
    chesscom: text(saved.chesscom, 60),
    lichess: text(saved.lichess, 60),
    autoImport: flag(saved.autoImport),
    ranking: flag(saved.ranking),
    siteRatings: site && { bullet: elo(site.bullet), blitz: elo(site.blitz), rapid: elo(site.rapid), at: site.at as number },
    puzzle: rating(saved.puzzle),
    bots: { bullet: rating(bots.bullet), blitz: rating(bots.blitz), rapid: rating(bots.rapid), classical: rating(bots.classical) },
    untimed: saved.untimed ? rating(saved.untimed) : undefined,
    onboarded: flag(saved.onboarded),
    knowsRules: flag(saved.knowsRules),
    motive: typeof saved.motive === 'string' ? (saved.motive as Profile['motive']) : undefined,
    placedLevel: isNumber(saved.placedLevel) ? saved.placedLevel : null,
    minutesPerDay: isNumber(saved.minutesPerDay) && saved.minutesPerDay > 0 ? saved.minutesPerDay : base.minutesPerDay,
    streak: { days: isNumber(streak.days) ? streak.days : 0, best: isNumber(streak.best) ? streak.best : 0, last: text(streak.last, 10) },
    achievements: isRecord(saved.achievements) ? (Object.fromEntries(Object.entries(saved.achievements).filter(([, at]) => isNumber(at))) as Record<string, number>) : {},
  };
  return clean;
}
