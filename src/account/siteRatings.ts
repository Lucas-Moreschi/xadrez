import { loadProfile, updateProfile, type Profile } from '../storage/profile';

export type SiteRatings = NonNullable<Profile['siteRatings']>;

/** Ratings públicos de um usuário do Chess.com. Erros: 'notfound' (usuário não existe) ou 'network'. */
export async function fetchSiteRatings(username: string, signal?: AbortSignal): Promise<SiteRatings> {
  const user = encodeURIComponent(username.trim().toLowerCase());
  let response: Response;
  try {
    response = await fetch(`https://api.chess.com/pub/player/${user}/stats`, { signal });
  } catch {
    throw new Error('network');
  }
  if (response.status === 404 || response.status === 410) throw new Error('notfound');
  if (!response.ok) throw new Error('network');
  const stats = (await response.json()) as Record<string, { last?: { rating?: number } } | undefined>;
  const pick = (key: string) => stats[key]?.last?.rating;
  return { bullet: pick('chess_bullet'), blitz: pick('chess_blitz'), rapid: pick('chess_rapid'), at: Date.now() };
}

const STALE = 12 * 60 * 60 * 1000;

/** Atualiza os ratings guardados se já passaram algumas horas. Sem usuário ou sem internet, não faz nada. */
export async function refreshSiteRatings(force = false): Promise<void> {
  const profile = await loadProfile();
  if (!profile.chesscom) return;
  if (!force && profile.siteRatings && Date.now() - profile.siteRatings.at < STALE) return;
  const siteRatings = await fetchSiteRatings(profile.chesscom);
  await updateProfile({ siteRatings });
}
