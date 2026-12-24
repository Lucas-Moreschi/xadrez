// Filtros da lista de partidas: quem abre uma partida e volta encontra a lista como deixou.
const KEY = 'xadrez.partidas-filtro';

export function keepGamesFilter(search: string): void {
  try {
    sessionStorage.setItem(KEY, search);
  } catch {
    // sem armazenamento: a volta abre a lista inteira
  }
}

export function gamesPath(): string {
  try {
    return `/partidas${sessionStorage.getItem(KEY) ?? ''}`;
  } catch {
    return '/partidas';
  }
}
