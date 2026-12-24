import { useEffect, useState } from 'react';
import { listGames } from '../storage/games';
import { loadProfile } from '../storage/profile';
import { fetchChessCom, fetchLichess, keepGames, toSavedGame, type Site } from './importers';

// Traz sozinho as partidas jogadas no Chess.com e no Lichess desde a última que já está na lista.

const KEY = 'xadrez.partidas-novas';
const WAIT = 4 * 60 * 60 * 1000;
const MAX = 25;

interface State {
  /** quando buscou pela última vez */
  at: number;
  /** partidas trazidas que a pessoa ainda não viu */
  fresh: string[];
}

function read(): State {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? 'null') as State | null;
    if (saved && Array.isArray(saved.fresh)) return saved;
  } catch {
    // estado ilegível: começa do zero
  }
  return { at: 0, fresh: [] };
}

const write = (state: State) => {
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    // sem espaço: só busca de novo na próxima vez
  }
};

let running: Promise<void> | null = null;

async function run(): Promise<void> {
  const profile = await loadProfile();
  if (profile.autoImport === false || !navigator.onLine || Date.now() - read().at < WAIT) return;
  write({ ...read(), at: Date.now() });
  const games = await listGames();
  for (const site of ['chesscom', 'lichess'] as Site[]) {
    const user = profile[site].trim();
    // Só continua o que a pessoa começou: quem nunca trouxe partidas deste site escolhe as primeiras.
    const latest = Math.max(0, ...games.filter((game) => game.source === site && game.userColor).map((game) => game.createdAt));
    if (!user || latest === 0) continue;
    try {
      const remote = await (site === 'chesscom' ? fetchChessCom : fetchLichess)(user, MAX);
      const found = remote.filter((game) => game.endedAt > latest).flatMap((game) => toSavedGame(game, site, user) ?? []);
      const { added } = await keepGames(found);
      const state = read();
      write({ ...state, fresh: [...state.fresh, ...added] });
    } catch {
      // sem internet ou site fora do ar: tenta na próxima vez
    }
  }
}

/** Partidas novas que chegaram sozinhas, e como marcar que a pessoa já viu. */
export function useNewGames(): { fresh: string[]; seen: () => void } {
  const [fresh, setFresh] = useState(() => read().fresh);
  useEffect(() => {
    let alive = true;
    running ??= run().finally(() => (running = null));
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
