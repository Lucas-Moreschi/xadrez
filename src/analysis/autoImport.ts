import { useEffect, useState } from 'react';
import { listGames } from '../storage/games';
import { loadProfile } from '../storage/profile';
import { fetchSince, keepGames, toSavedGame, type Site } from './importers';

// Traz sozinho as partidas jogadas no Chess.com e no Lichess desde a última que já está na lista.

const KEY = 'xadrez.partidas-novas';
const WAIT = 4 * 60 * 60 * 1000;
/** depois de uma falha, tenta de novo mais cedo */
const RETRY = 10 * 60 * 1000;
/** quantas por vez de cada site; o que sobrar vem na próxima visita */
const MAX = 200;

interface State {
  /** quando buscou pela última vez */
  at: number;
  /** partidas trazidas que a pessoa ainda não viu */
  fresh: string[];
  /** até quando já buscou, por "site:usuário" */
  marks: Record<string, number>;
}

function read(): State {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? 'null') as State | null;
    if (saved && Array.isArray(saved.fresh)) return { ...saved, marks: saved.marks ?? {} };
  } catch {
    // estado ilegível: começa do zero
  }
  return { at: 0, fresh: [], marks: {} };
}

const write = (state: State) => {
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    // sem espaço: só busca de novo na próxima vez
  }
};

let running: Promise<void> | null = null;

/** Traz as partidas novas de um site. Devolve se ficaram outras para a próxima vez. */
async function bring(site: Site, user: string): Promise<boolean> {
  const mark = `${site}:${user.toLowerCase()}`;
  // Só continua o que a pessoa começou: quem nunca trouxe partidas deste site escolhe as primeiras.
  const since = read().marks[mark] ?? Math.max(0, ...(await listGames()).filter((game) => game.source === site && game.userColor).map((game) => game.createdAt));
  if (since === 0) return false;
  const { games, more } = await fetchSince(site, user, since, MAX);
  const found = [];
  for (const game of games) {
    const saved = toSavedGame(game, site, user);
    if (saved) found.push(saved);
    await new Promise((resolve) => setTimeout(resolve)); // ler muitas de uma vez travaria a tela
  }
  const { added } = await keepGames(found, true);
  const state = read();
  write({ ...state, fresh: [...new Set([...state.fresh, ...added])], marks: { ...state.marks, [mark]: Math.max(since, ...games.map((game) => game.endedAt)) } });
  // Sem nada de novo no trecho, insistir traria o mesmo trecho.
  return more && games.length > 0;
}

export async function bringNewGames(): Promise<void> {
  const profile = await loadProfile();
  if (profile.autoImport === false || !navigator.onLine || Date.now() - read().at < WAIT) return;
  let next = Date.now();
  for (const site of ['chesscom', 'lichess'] as Site[]) {
    const user = profile[site].trim();
    if (!user) continue;
    try {
      if (await bring(site, user)) next = 0;
    } catch {
      next = Math.min(next, Date.now() - WAIT + RETRY); // site fora do ar
    }
  }
  write({ ...read(), at: next });
}

/** Partidas novas que chegaram sozinhas, e como marcar que a pessoa já viu. */
export function useNewGames(): { fresh: string[]; seen: () => void } {
  const [fresh, setFresh] = useState(() => read().fresh);
  useEffect(() => {
    let alive = true;
    running ??= bringNewGames().finally(() => (running = null));
    void running.then(() => alive && setFresh(read().fresh));
    return () => {
      alive = false;
    };
  }, []);
  return {
    fresh,
    seen: () => {
      write({ ...read(), fresh: [] });
      setFresh([]);
    },
  };
}
