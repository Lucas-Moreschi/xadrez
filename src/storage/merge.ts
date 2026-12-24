import { DEFAULT_PROFILE, cleanProfile, isNumber, isRecord, RHYTHMS, type Profile, type Rating } from './profileShape';

// Como juntar duas versões do mesmo registro, feitas em aparelhos diferentes, sem perder o progresso de nenhuma.
//
// `base` é a última versão que os dois lados tinham em comum. Com ela dá para saber o que cada um mudou:
// só um lado mexeu, vale o dele; os dois contaram algo, as contas se somam. Sem ela (primeiro encontro
// dos dois aparelhos, cópia de segurança) vale o maior, que nunca conta a mesma coisa duas vezes.

export type Newer = 'local' | 'remote';

/** Mesmo conteúdo? Compara como ele viaja: em JSON. */
export const same = (a: unknown, b: unknown): boolean => a === b || JSON.stringify(a) === JSON.stringify(b);

/** Registros em que vale a pena guardar a versão comum. Os outros são trocados inteiros pelo mais novo. */
export const keepsBase = (k: string): boolean => /^(profile|lesson|puzzle|train|bot):/.test(k);

type Numbers = Record<string, unknown>;
const num = (value: unknown) => (isNumber(value) ? value : 0);

/** Contador que só cresce, visto dos dois lados. */
const sum = (base: Numbers | undefined, local: Numbers, remote: Numbers, key: string) =>
  base ? Math.max(0, num(remote[key]) + num(local[key]) - num(base[key])) : Math.max(num(local[key]), num(remote[key]));

const keysOf = (...items: object[]) => [...new Set(items.flatMap((item) => Object.keys(item)))];
const mapKeys = (keys: string[], value: (key: string) => unknown) => Object.fromEntries(keys.map((key) => [key, value(key)]).filter(([, v]) => v !== undefined));

/** Valor simples: quem mudou leva; se os dois mudaram, o mais novo. */
function pick<T>(base: T, local: T, remote: T, newer: Newer): T {
  if (same(local, base)) return remote;
  if (same(remote, base)) return local;
  return newer === 'local' ? local : remote;
}

/** Os ganhos e perdas dos dois aparelhos se somam. Sem versão comum, vale o rating com mais partidas. */
function mergeRating(base: Rating | undefined, local: Rating, remote: Rating, newer: Newer): Rating {
  if (base) {
    if (same(local, base)) return remote;
    if (same(remote, base)) return local;
    // Menos partidas que antes: a pessoa zerou o progresso desse lado.
    if (local.n < base.n) return local;
    if (remote.n < base.n) return remote;
    if (base.n > 0) return { r: Math.max(100, Math.min(3200, remote.r + local.r - base.r)), n: remote.n + local.n - base.n };
  }
  if (local.n !== remote.n) return local.n > remote.n ? local : remote;
  return newer === 'local' ? local : remote;
}

const dayNumber = (day: string) => Math.round(Date.parse(`${day}T00:00:00Z`) / 86_400_000);

/** Junta os períodos de estudo: dias vizinhos nos dois aparelhos viram uma sequência só. */
function mergeStreak(base: Profile['streak'] | undefined, local: Profile['streak'], remote: Profile['streak']): Profile['streak'] {
  if (base?.last) {
    if (!local.last) return local; // zerou o progresso
    if (!remote.last) return remote;
  }
  const best = Math.max(local.best, remote.best);
  if (!local.last || !remote.last) return { ...(local.last ? local : remote), best };
  const [older, last] = local.last <= remote.last ? [local, remote] : [remote, local];
  const start = (streak: Profile['streak']) => dayNumber(streak.last) - streak.days + 1;
  const joined = dayNumber(older.last) >= start(last) - 1;
  const days = joined ? dayNumber(last.last) - Math.min(start(older), start(last)) + 1 : last.days;
  if (!Number.isFinite(days)) return { ...last, best };
  return { days, best: Math.max(best, days), last: last.last };
}

/** Conquistas dos dois lados, com a data em que saiu primeiro. Some só o que um lado apagou. */
function mergeAchievements(base: Profile['achievements'] | undefined, local: Profile['achievements'], remote: Profile['achievements']) {
  return mapKeys(keysOf(remote, local), (id) => {
    if (id in local && id in remote) return Math.min(local[id], remote[id]);
    return base && id in base ? undefined : (local[id] ?? remote[id]);
  }) as Profile['achievements'];
}

export function mergeProfile(baseRaw: unknown, localRaw: unknown, remoteRaw: unknown, newer: Newer): Profile {
  const [local, remote] = [cleanProfile(localRaw), cleanProfile(remoteRaw)];
  const known = baseRaw === undefined ? undefined : cleanProfile(baseRaw);
  // Sem versão comum, "mudou" quer dizer diferente do perfil recém-criado.
  const base = known ?? DEFAULT_PROFILE;
  const plain = mapKeys(keysOf(remote, local), (key) => pick(base[key as keyof Profile], local[key as keyof Profile], remote[key as keyof Profile], newer));
  const sites = [local.siteRatings, remote.siteRatings];
  return {
    ...(plain as unknown as Profile),
    ...(plain.siteRatings && sites[0] && sites[1] ? { siteRatings: sites[0].at > sites[1].at ? sites[0] : sites[1] } : {}),
    ...(local.onboarded || remote.onboarded ? { onboarded: true } : {}),
    puzzle: mergeRating(known?.puzzle, local.puzzle, remote.puzzle, newer),
    bots: Object.fromEntries(RHYTHMS.map((rhythm) => [rhythm, mergeRating(known?.bots[rhythm], local.bots[rhythm], remote.bots[rhythm], newer)])) as Profile['bots'],
    ...(local.untimed && remote.untimed ? { untimed: mergeRating(known?.untimed, local.untimed, remote.untimed, newer) } : {}),
    streak: mergeStreak(known?.streak, local.streak, remote.streak),
    achievements: mergeAchievements(known?.achievements, local.achievements, remote.achievements),
  };
}

const COUNTERS = ['tries', 'fails', 'wins', 'solved', 'runs'];

/** Registro de treino: os contadores se somam, o recorde é o maior e o resto vem de quem treinou por último. */
function mergeRecord(base: Numbers | undefined, local: Numbers, remote: Numbers, newer: Newer): Numbers {
  const localLast = isNumber(local.at) && isNumber(remote.at) && local.at !== remote.at ? local.at > remote.at : newer === 'local';
  const out = localLast ? { ...local } : { ...remote };
  for (const key of COUNTERS) if (isNumber(local[key]) || isNumber(remote[key])) out[key] = sum(base, local, remote, key);
  if (isNumber(local.best) || isNumber(remote.best)) out.best = Math.max(num(local.best), num(remote.best));
  if (typeof local.first === 'boolean' && typeof remote.first === 'boolean') out.first = local.first && remote.first;
  return out;
}

function mergeLesson(base: Numbers | undefined, local: Numbers, remote: Numbers): Numbers {
  const dates = [local.at, remote.at].filter(isNumber);
  return {
    ...remote,
    ...local,
    done: Boolean(local.done || remote.done),
    best: Math.max(num(local.best), num(remote.best)),
    attempts: sum(base, local, remote, 'attempts'),
    ...(local.studied || remote.studied ? { studied: true } : {}),
    ...(dates.length > 0 ? { at: Math.min(...dates) } : {}),
  };
}

/** Repertório montado pela pessoa: fica com as linhas dos dois lados, menos as que um deles apagou. */
function mergeLines(base: unknown, local: Numbers, remote: Numbers): Numbers {
  const lines = (value: unknown) => new Map((isRecord(value) && Array.isArray(value.lines) ? value.lines : []).map((line) => [JSON.stringify([line?.side, line?.moves]), line] as const));
  const [before, here, there] = [lines(base), lines(local), lines(remote)];
  const all = new Map([...there, ...here]);
  for (const id of before.keys()) if (!here.has(id) || !there.has(id)) all.delete(id);
  return { ...remote, ...local, lines: [...all.values()] };
}

/** A versão que fica quando os dois lados mudaram o registro `k` ("gaveta:nome"). */
export function merge(k: string, base: unknown, local: unknown, remote: unknown, newer: Newer): unknown {
  if (same(local, remote)) return remote;
  if (k === 'profile:me') return mergeProfile(base, local, remote, newer);
  if (base !== undefined) {
    if (same(local, base)) return remote;
    if (same(remote, base)) return local;
  }
  const latest = newer === 'local' ? local : remote;
  const [ns, kind] = k.split(':');
  // Recordes guardados como um número só.
  if (ns === 'train' && (kind === 'calc' || kind === 'guess') && isNumber(local) && isNumber(remote)) return Math.max(local, remote);
  if (!isRecord(local) || !isRecord(remote)) return latest;
  const common = isRecord(base) ? base : undefined;
  if (ns === 'lesson') return mergeLesson(common, local, remote);
  if (ns === 'puzzle') return mergeRecord(common, local, remote, newer);
  if (ns === 'bot' && isNumber(local.offset) && isNumber(remote.offset)) {
    if (!common || num(common.n) === 0) return num(local.n) === num(remote.n) ? latest : num(local.n) > num(remote.n) ? local : remote;
    return { offset: Math.max(-300, Math.min(300, remote.offset + local.offset - num(common.offset))), n: sum(common, local, remote, 'n') };
  }
  // A partida é a mesma; o que varia é o que cada aparelho anotou nela (análise, lado da pessoa).
  if (ns === 'game') {
    const [old, recent] = newer === 'local' ? [remote, local] : [local, remote];
    return mapKeys(keysOf(old, recent), (key) => recent[key] ?? old[key]);
  }
  if (ns !== 'train') return latest;
  if (kind === 'day') return mapKeys(keysOf(remote, local), (key) => sum(common, local, remote, key));
  if (kind === 'vision') return mapKeys(keysOf(remote, local), (key) => Math.max(num(local[key]), num(remote[key])));
  if (kind === 'myrep') return mergeLines(base, local, remote);
  return mergeRecord(common, local, remote, newer);
}
