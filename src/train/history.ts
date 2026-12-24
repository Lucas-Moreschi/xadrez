import { useEffect, useState } from 'react';
import { listData, onDataChange, updateData } from '../storage/data';
import type { Puzzle } from './puzzles';
import { expectedScore } from './rating';

/** O que guardamos de cada problema que o jogador já tentou. */
export interface PuzzleRecord {
  rating: number;
  /** rating da pessoa na primeira tentativa; falta nos registros antigos e nos da corrida, que ficam fora da comparação por tema */
  mine?: number;
  themes: string[];
  tries: number;
  fails: number;
  /** acertou de primeira na primeira vez que viu */
  first: boolean;
  /** acertou de primeira na última tentativa */
  clean: boolean;
  at: number;
  /** fila de revisão dos errados: estágio e a partir de quando refazer */
  stage?: number;
  due?: number;
}

const HOUR = 60 * 60 * 1000;
/** espera até a próxima revisão de um problema errado, por estágio */
const REVIEW_WAIT = [12 * HOUR, 3 * 24 * HOUR, 10 * 24 * HOUR];

/**
 * O registro depois de uma tentativa. Problema errado entra na fila de revisão, e três acertos em dias diferentes
 * tiram ele de lá: acertar antes da hora não conta, porque a resposta ainda está fresca.
 */
export function nextRecord(old: PuzzleRecord | undefined, puzzle: Pick<Puzzle, 'rating' | 'themes'>, clean: boolean, now: number, mine?: number): PuzzleRecord {
  const record: PuzzleRecord = {
    rating: puzzle.rating,
    themes: puzzle.themes,
    tries: (old?.tries ?? 0) + 1,
    fails: (old?.fails ?? 0) + (clean ? 0 : 1),
    first: old ? old.first : clean,
    clean,
    at: now,
  };
  const base = old ? old.mine : mine;
  if (base !== undefined) record.mine = base;
  if (!clean) {
    record.stage = 0;
    record.due = now + REVIEW_WAIT[0];
  } else if (old?.due !== undefined) {
    const early = old.due > now;
    const stage = (old.stage ?? 0) + (early ? 0 : 1);
    if (stage < REVIEW_WAIT.length) {
      record.stage = stage;
      record.due = early ? old.due : now + REVIEW_WAIT[stage];
    }
  }
  return record;
}

/** Registra uma tentativa. `mine` é o rating da pessoa, quando a tentativa serve para comparar temas. */
export const recordAttempt = (puzzle: Puzzle, clean: boolean, mine?: number, now = Date.now()): Promise<PuzzleRecord | undefined> =>
  updateData<PuzzleRecord | undefined>('puzzle', puzzle.id, undefined, (old) => nextRecord(old, puzzle, clean, now, mine));

export interface PuzzleHistory {
  loaded: boolean;
  records: Map<string, PuzzleRecord>;
}

export function usePuzzleHistory(): PuzzleHistory {
  const [state, setState] = useState<PuzzleHistory>({ loaded: false, records: new Map() });
  useEffect(() => {
    let alive = true;
    const load = () =>
      listData<PuzzleRecord>('puzzle').then(
        (rows) => alive && setState({ loaded: true, records: new Map(rows) }),
        () => alive && setState((current) => ({ ...current, loaded: true })),
      );
    void load();
    const stop = onDataChange((ns) => {
      if (ns === 'puzzle') void load();
    });
    return () => {
      alive = false;
      stop();
    };
  }, []);
  return state;
}

export const loadHistory = async (): Promise<Map<string, PuzzleRecord>> => new Map(await listData<PuzzleRecord>('puzzle'));

/** Problemas errados que já podem ser refeitos, do mais antigo para o mais novo. */
export function dueFailed(records: ReadonlyMap<string, PuzzleRecord>, now = Date.now()): Array<[string, PuzzleRecord]> {
  return [...records.entries()].filter(([, record]) => record.due !== undefined && record.due <= now).sort((a, b) => a[1].due! - b[1].due!);
}

/** Quantos estão na fila de revisão, contando os que ainda não venceram. */
export const waitingFailed = (records: ReadonlyMap<string, PuzzleRecord>) => [...records.values()].filter((record) => record.due !== undefined).length;

/** Quantos a pessoa já resolveu sem erro pelo menos uma vez. */
export const solvedCount = (records: ReadonlyMap<string, PuzzleRecord>) => [...records.values()].filter((record) => record.tries > record.fails).length;

export interface ThemeStat {
  theme: string;
  seen: number;
  /** quantos o jogador acertou de primeira na primeira vez */
  solved: number;
  /** quantos ele acertaria se fosse neste tema igual ao que é nos outros */
  expected: number;
}

/** Aproveitamento por tema, contando só a primeira tentativa em cada problema. */
export function themeStats(records: ReadonlyMap<string, PuzzleRecord>): ThemeStat[] {
  const rows = [...records.values()].filter((record) => record.mine !== undefined).map((record) => ({ ...record, chance: expectedScore(record.mine!, record.rating) }));
  // Rating atrasado (a pessoa melhorou, ou começou no número errado) mexe em todos os temas igual: desconta a média.
  const drift = rows.length ? rows.reduce((sum, row) => sum + (row.first ? 1 : 0) - row.chance, 0) / rows.length : 0;
  const stats = new Map<string, ThemeStat>();
  for (const row of rows) {
    for (const theme of row.themes) {
      const stat = stats.get(theme) ?? { theme, seen: 0, solved: 0, expected: 0 };
      stat.seen += 1;
      if (row.first) stat.solved += 1;
      stat.expected += Math.max(0.02, Math.min(0.98, row.chance + drift));
      stats.set(theme, stat);
    }
  }
  return [...stats.values()];
}

/** Com menos problemas que isto, a diferença é acaso. */
export const THEME_MIN = 15;
/** Quantos desvios abaixo do esperado contam como fraqueza. São dezenas de temas testados de uma vez, por isso o corte é alto. */
const CLEAR = 2.8;

const gapOf = ({ seen, solved, expected }: ThemeStat) => {
  const chance = expected / seen;
  return (solved - expected) / Math.sqrt(seen * chance * (1 - chance));
};

/** Temas em que a pessoa vai claramente pior (ou melhor) do que nos outros. Do caso mais claro para o menos. */
export const weakThemes = (stats: readonly ThemeStat[]) => stats.filter((stat) => stat.seen >= THEME_MIN && gapOf(stat) <= -CLEAR).sort((a, b) => gapOf(a) - gapOf(b));
export const strongThemes = (stats: readonly ThemeStat[]) => stats.filter((stat) => stat.seen >= THEME_MIN && gapOf(stat) >= CLEAR).sort((a, b) => gapOf(b) - gapOf(a));
