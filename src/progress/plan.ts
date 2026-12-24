import type { I18n, Text } from '../i18n';
import { suggestBot } from '../bots/ladder';
import { LESSONS, lessonsOf, levelForRating } from '../learn/catalog';
import { dueReviews, type LearnState } from '../learn/progress';
import type { LessonInfo } from '../learn/types';
import type { Profile } from '../storage/profile';
import { dueFailed, themeStats, weakThemes, type PuzzleRecord } from '../train/history';
import { findTheme } from '../train/themes';
import { EMPTY_DAY, totalOf, type Activity, type DayLog } from './day';
import { diagnose, MIN_GAMES } from './diagnosis';
import type { Insights, Mistake } from './insights';
import { dayKey } from './streak';
import { STUDY_DAYS, weekDays, type GoalKind, type WeekPlan } from './week';

/** Minutos que cada coisa costuma levar. A lição tem o tempo dela, escrito no conteúdo. */
export const UNIT: Record<Activity, number> = { lessons: 9, reviews: 3, puzzles: 1, redone: 1, mistakes: 1.5, games: 10, drills: 3, endgames: 5, openings: 3 };

/** Quanto leva, em média, uma lição do nível. */
export function lessonMinutes(level: number): number {
  const lessons = lessonsOf(level);
  return lessons.length ? lessons.reduce((sum, lesson) => sum + lesson.minutes, 0) / lessons.length : UNIT.lessons;
}

/** Quem ainda aprende a mover as peças faz só lições: quantas cabem no dia. */
export const noviceLessons = (minutes: number): number => Math.max(1, Math.min(4, Math.floor(minutes / lessonMinutes(0))));

/** Sabe as regras, mas perde peças: começa por estas, e só depois faz o resto do nível 0. */
const KEEP_PIECES = ['n0-13-valor-das-pecas', 'n0-19-pecas-penduradas', 'n0-23-salvar-peca-atacada', 'n0-24-com-que-peca-capturar', 'n0-26-qual-e-a-ameaca'];

/** Lição de regra que a pessoa disse já saber. Continua aberta na lista, mas o app não a manda para lá. */
const known = (profile: Profile, lesson: LessonInfo): boolean => profile.knowsRules === true && lesson.level === 0 && lesson.order <= 12;

/** Nível em que o jogador está estudando: o do nivelamento (ou do rating dele), nunca antes da primeira lição em aberto. */
export function currentLevel(profile: Profile, learn: LearnState): number {
  const placed = profile.placedLevel ?? (profile.siteRatings?.blitz ? levelForRating(profile.siteRatings.blitz) : 0);
  const open = [0, 1, 2, 3, 4].find((level) => level >= placed && lessonsOf(level).some((lesson) => !learn.lessons.get(lesson.id)?.done && !known(profile, lesson)));
  return open ?? placed;
}

/** Lições que ensinam a mover as peças, até o xeque-mate. */
const MOVES_LESSONS = lessonsOf(0).filter((lesson) => lesson.order <= 9);

/** A pessoa mostrou que já sabe jogar, mesmo sem dizer. Abrir um problema ou outro por curiosidade não conta. */
const showedIt = (profile: Profile): boolean =>
  profile.knowsRules === true ||
  Boolean(profile.placedLevel || profile.siteRatings || profile.chesscom || profile.lichess) ||
  profile.puzzle.n >= 10 ||
  Object.values(profile.bots).reduce((sum, rating) => sum + rating.n, profile.untimed?.n ?? 0) >= 3;

/** Ainda está aprendendo a mover as peças: problema e partida só atrapalham. */
export const learningMoves = (profile: Profile, learn: LearnState): boolean => !showedIt(profile) && MOVES_LESSONS.some((lesson) => !learn.lessons.get(lesson.id)?.done);

/** A próxima lição a fazer. */
export function upNext(profile: Profile, learn: LearnState): LessonInfo | undefined {
  const level = currentLevel(profile, learn);
  const open = (lesson: LessonInfo) => !learn.lessons.get(lesson.id)?.done;
  const first = level === 0 && profile.knowsRules ? LESSONS.find((lesson) => KEEP_PIECES.includes(lesson.id) && open(lesson)) : undefined;
  return first ?? LESSONS.find((lesson) => lesson.level >= level && open(lesson) && !known(profile, lesson)) ?? LESSONS.find(open);
}

/** Dias até um erro acertado voltar. Depois do último acerto, em dias diferentes, ele sai da lista. */
export const MISTAKE_WAIT = [1, 3, 10];
const DAY = 24 * 60 * 60 * 1000;

export interface MistakeRecord {
  solved: number;
  tries: number;
  at: number;
  /** acertos sem ajuda em dias diferentes; falta nos registros antigos, que saíam da lista no primeiro acerto */
  stage?: number;
  due?: number;
}

/** O registro depois de um treino. `clean`: achou sozinho, na primeira tentativa. */
export function nextMistake(old: MistakeRecord | undefined, clean: boolean, now = Date.now()): MistakeRecord {
  const base = { solved: (old?.solved ?? 0) + (clean ? 1 : 0), tries: (old?.tries ?? 0) + 1, at: now };
  // Um terço de dia a menos: quem treinou ontem à noite já pode treinar hoje cedo.
  const after = (days: number) => now + days * DAY - DAY / 3;
  if (!clean) return { ...base, stage: 0, due: after(1) };
  // Acertar de novo antes da hora não adianta a volta.
  if (old?.stage !== undefined && old.due !== undefined && old.due > now) return { ...base, stage: old.stage, due: old.due };
  const stage = (old?.stage ?? 0) + 1;
  return stage > MISTAKE_WAIT.length ? { ...base, stage } : { ...base, stage, due: after(MISTAKE_WAIT[stage - 1]) };
}

const isPending = (record: MistakeRecord | undefined, now: number): boolean => {
  if (!record) return true;
  if (record.stage === undefined) return record.solved === 0;
  return record.due !== undefined && record.due <= now;
};

/** Os erros para treinar agora: os que ainda não foram acertados e os que está na hora de rever. */
export const pendingMistakes = (insights: Insights | null, records: ReadonlyMap<string, MistakeRecord>, now = Date.now()): Mistake[] =>
  (insights?.mistakes ?? []).filter((mistake) => isPending(records.get(mistake.id), now));

export interface Task {
  kind: Activity;
  title: string;
  detail: string;
  /** por que isto está na lista de hoje */
  why: string;
  to: string;
  done: number;
  target: number;
  /** minutos que cada unidade costuma levar */
  minutes: number;
}

export interface TodayInput {
  profile: Profile;
  learn: LearnState;
  days: ReadonlyMap<string, DayLog>;
  week: WeekPlan;
  puzzles: ReadonlyMap<string, PuzzleRecord>;
  /** erros próprios para treinar agora */
  mistakes: number;
  now?: number;
}

/** O que cansa mais e pede tempo inteiro entra primeiro; problemas e erros próprios preenchem o que sobra. */
const WHOLE: GoalKind[] = ['lessons', 'games', 'endgames', 'openings', 'drills'];

/**
 * A parte de hoje do plano da semana, em quantidades que cabem no tempo escolhido.
 * A conta sai do que estava feito até ontem: a lista não muda enquanto a pessoa a cumpre.
 */
export function planToday({ learn, days, week, puzzles, mistakes, now = Date.now() }: TodayInput): Array<{ kind: Activity; target: number }> {
  const key = dayKey(now);
  const today = days.get(key) ?? EMPTY_DAY;
  const { minutes } = week;
  const out: Array<{ kind: Activity; target: number }> = [];
  let left = minutes;
  const take = (kind: Activity, target: number, cost = UNIT[kind]) => {
    if (target <= 0) return;
    out.push({ kind, target });
    left -= target * cost;
  };

  take('reviews', Math.min(dueReviews(learn, now).length + today.reviews, Math.max(1, Math.min(3, Math.floor(minutes / 15)))));
  const lesson = lessonMinutes(week.level);
  const lessonsLeft = LESSONS.some((item) => !learn.lessons.get(item.id)?.done);
  if (week.novice) {
    if (lessonsLeft || today.lessons > 0) take('lessons', Math.max(1, Math.min(4, Math.floor(left / lesson))));
    return out;
  }

  const past = weekDays(week.start)
    .filter((day) => day < key)
    .map((day) => days.get(day) ?? EMPTY_DAY);
  const day = Math.min(STUDY_DAYS, past.filter((log) => totalOf(log) > 0).length + 1);
  /** quanto falta, até o fim do dia de hoje, para a meta estar em dia */
  const behind = (kind: GoalKind) => {
    const goal = week.goals.find((item) => item.kind === kind);
    if (!goal) return 0;
    return (goal.target * day) / STUDY_DAYS - past.reduce((sum, log) => sum + (log[kind] ?? 0), 0);
  };

  take('redone', Math.min(dueFailed(puzzles, now).length + today.redone, minutes >= 30 ? 5 : 3));

  const chosen = new Map<GoalKind, number>();
  const goalOf = (kind: GoalKind) => week.goals.find((goal) => goal.kind === kind)!.target;
  const minutesOf = (kind: GoalKind) => (kind === 'lessons' ? lesson : UNIT[kind]);
  // Todo dia sobra um pouco para tática: problemas ou um treino rápido.
  const spare = Math.max(3, minutes * 0.2);
  let used = 0;
  const queue = WHOLE.map((kind) => ({ kind, need: behind(kind) }))
    .filter(({ kind, need }) => need > 0 && (kind !== 'lessons' || lessonsLeft || today.lessons > 0))
    // Primeiro a meta mais atrasada, em fração dela: assim a que tem poucas unidades na semana não fica sempre para depois.
    .sort((a, b) => b.need / goalOf(b.kind) - a.need / goalOf(a.kind));
  for (const { kind, need } of queue) {
    const room = kind === 'drills' ? left : left - spare;
    // Alguma coisa inteira entra sempre, mesmo que passe um pouco do tempo; o resto só se couber.
    for (let n = Math.max(Math.round(need), chosen.size === 0 ? 1 : 0); n > 0 && (used + minutesOf(kind) <= room + 0.5 || used === 0); n--) {
      chosen.set(kind, (chosen.get(kind) ?? 0) + 1);
      used += minutesOf(kind);
    }
  }
  for (const kind of WHOLE) take(kind, chosen.get(kind) ?? 0, minutesOf(kind));
  take('mistakes', Math.min(mistakes + today.mistakes, Math.max(0, Math.round(behind('mistakes'))), Math.max(0, Math.floor((left - 3) / UNIT.mistakes))));
  const puzzlesToday = Math.floor(left);
  if (puzzlesToday >= 3 || out.length === 0) take('puzzles', Math.max(3, puzzlesToday));

  const order: Activity[] = ['reviews', 'lessons', 'drills', 'puzzles', 'redone', 'mistakes', 'openings', 'endgames', 'games'];
  return out.sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind));
}

const TO: Record<Exclude<Activity, 'reviews' | 'lessons' | 'games' | 'drills'>, string> = {
  puzzles: '/treinar/problemas',
  redone: '/treinar/problemas?modo=revisao',
  mistakes: '/treinar/erros',
  endgames: '/treinar/finais',
  openings: '/treinar/aberturas',
};

/** Os três treinos de atenção, um por dia. */
const DRILL_PATHS = ['/treinar/solto', '/treinar/capturar', '/treinar/ameaca'];

/** A sessão de hoje, pronta para a tela: o que fazer, em que ordem, quanto e por quê. */
export function buildTasks({ i18n, ...input }: TodayInput & { i18n: I18n }): Task[] {
  const { t, tx, count } = i18n;
  const { profile, learn, days, week, puzzles, mistakes, now = Date.now() } = input;
  const today = days.get(dayKey(now)) ?? EMPTY_DAY;
  const next = upNext(profile, learn);
  const due = dueReviews(learn, now);
  const failed = dueFailed(puzzles, now).length;
  const drill = DRILL_PATHS[new Date(now).getDay() % DRILL_PATHS.length];
  // Quem vai jogar pela primeira vez joga com ajuda.
  const first = week.level === 0 && today.games === 0 && Object.values(profile.bots).every((rating) => rating.n === 0) && !profile.untimed;
  const mine = profile.bots.blitz.n > 0 ? profile.bots.blitz.r : (profile.siteRatings?.blitz ?? profile.untimed?.r ?? profile.bots.rapid.r);

  const parts: Record<Activity, { title: string; detail: string; to: string; minutes?: number }> = {
    reviews: { title: t('plan.reviews'), detail: due.length > 0 ? count('learn.reviewsDue', due.length) : t('plan.done'), to: due.length > 0 ? `/aprender/${due[0]}?modo=prova` : '/aprender' },
    lessons: {
      title: t('plan.lesson'),
      detail: next ? `${tx(next.title)}, ${t('learn.minutes', { n: next.minutes })}` : t('plan.done'),
      to: next ? `/aprender/${next.id}` : '/aprender',
      minutes: next?.minutes,
    },
    puzzles: { title: t('plan.puzzles'), detail: t('train.yourRating', { n: profile.puzzle.r }), to: TO.puzzles },
    redone: { title: t('plan.redo'), detail: failed > 0 ? count('train.reviewDue', failed) : t('plan.done'), to: TO.redone },
    mistakes: { title: t('plan.mistakes'), detail: mistakes > 0 ? count('plan.mistakesLeft', mistakes) : t('plan.done'), to: TO.mistakes },
    games: { title: t('plan.game'), detail: first ? t('plan.gameFirst') : t('plan.gameDetail', { name: suggestBot(mine).name }), to: first ? '/jogar?guiada=1' : '/jogar' },
    drills: { title: t('plan.drill'), detail: t(`drill.${drill.slice(9) as 'solto' | 'capturar' | 'ameaca'}.title`), to: drill },
    endgames: { title: t('plan.endgame'), detail: t('plan.endgameDetail'), to: TO.endgames },
    openings: { title: t('plan.opening'), detail: t('plan.openingDetail'), to: TO.openings },
  };
  return planToday(input).map(({ kind, target }) => {
    const { minutes = UNIT[kind], ...part } = parts[kind];
    const reason = week.goals.find((goal) => goal.kind === kind)?.reason;
    return { kind, ...part, why: reason ? t(`week.reason.${reason}`) : t(`home.why.${kind}`), done: Math.min(today[kind], target), target, minutes };
  });
}

export interface Advice {
  title: string;
  detail: string;
  to: string;
  action: string;
}

interface AdviceInput {
  i18n: I18n;
  insights: Insights | null;
  puzzles: ReadonlyMap<string, PuzzleRecord>;
  mistakes: readonly Mistake[];
  learn: LearnState;
  profile: Profile;
}

/** a lição sobre gestão do tempo */
const TIME_LESSON = 'n2-29-gestao-do-tempo';

const PHASE_SKILL = { open: 'openings', mid: 'tactics', end: 'endgames' } as const;

/** Por que o plano da semana é assim: até três conclusões tiradas dos números da própria pessoa. */
export function buildAdvice({ i18n, insights, puzzles, mistakes, learn, profile }: AdviceInput): Advice[] {
  const { t, tx, count } = i18n;
  const advice: Advice[] = [];
  const percent = (value: number) => Math.round(value);
  const { missing, phase, blunders, time, openings } = diagnose(insights);

  if (!insights || insights.games === 0) {
    advice.push({ title: t('advice.import.title'), detail: t('advice.import.detail'), to: '/partidas', action: t('advice.import.action') });
  } else if (missing > 0) {
    const waiting = insights.games - insights.analyzed;
    advice.push(
      waiting >= missing
        ? { title: t('advice.analyze.title'), detail: count('advice.analyze.detail', waiting, { need: MIN_GAMES }), to: '/partidas', action: t('advice.analyze.action') }
        : { title: t('advice.early.title'), detail: count('advice.early.detail', missing), to: '/jogar', action: t('advice.early.action') },
    );
  }

  if (insights && blunders) {
    advice.push({
      title: t('advice.blunders.title'),
      detail: t('advice.blunders.detail', { n: insights.perGame.blunder.toLocaleString(i18n.lang, { maximumFractionDigits: 1 }) }),
      to: '/treinar/solto',
      action: t('advice.blunders.action'),
    });
  }
  if (insights && phase) {
    const { worst, best } = phase;
    const level = currentLevel(profile, learn);
    const lesson = LESSONS.find((item) => item.skill === PHASE_SKILL[worst] && item.level <= level + 1 && !learn.lessons.get(item.id)?.done);
    advice.push({
      title: t(`advice.phase.${worst}`),
      detail: t('advice.phase.detail', { worst: percent(insights.phases[worst].accuracy!), best: percent(insights.phases[best].accuracy!) }),
      to: lesson ? `/aprender/${lesson.id}` : worst === 'end' ? '/treinar/finais' : worst === 'open' ? '/treinar/aberturas' : '/treinar/problemas?tema=middlegame',
      action: lesson ? tx(lesson.title) : t('advice.phase.action'),
    });
  }
  if (time) {
    advice.push({
      title: t('advice.time.title'),
      detail: t('advice.time.detail', { lost: time.timeLosses, total: time.losses }),
      to: `/aprender/${TIME_LESSON}`,
      action: t('advice.time.action'),
    });
  }
  if (openings[0]) {
    advice.push({
      title: t(`advice.opening.${openings[0].color}`, { name: tx(openings[0].name) }),
      detail: t('advice.opening.detail', { n: openings[0].games, score: percent(openings[0].score * 100) }),
      to: '/treinar/aberturas',
      action: t('advice.opening.action'),
    });
  }

  const weakTheme = weakThemes(themeStats(puzzles)).find((stat) => findTheme(stat.theme) && !['opening', 'middlegame', 'endgame'].includes(stat.theme));
  if (weakTheme) {
    const theme: { name: Text } = findTheme(weakTheme.theme)!;
    advice.push({
      title: t('advice.theme.title', { name: tx(theme.name) }),
      detail: t('advice.theme.detail', { solved: weakTheme.solved, seen: weakTheme.seen, expected: Math.round(weakTheme.expected) }),
      to: `/treinar/problemas?tema=${weakTheme.theme}`,
      action: t('advice.theme.action'),
    });
  }

  if (mistakes.length >= 3) {
    advice.push({ title: t('advice.mistakes.title'), detail: t('advice.mistakes.detail', { n: mistakes.length }), to: '/treinar/erros', action: t('advice.mistakes.action') });
  }
  return advice.slice(0, 3);
}
