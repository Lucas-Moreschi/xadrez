import { useEffect, useState } from 'react';
import { getData, listData, onDataChange, putData } from '../storage/data';
import type { Puzzle } from './puzzles';

/** O que guardamos de cada problema que o jogador já tentou. */
export interface PuzzleRecord {
  rating: number;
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

/** Registra uma tentativa. Problema errado entra na fila de revisão; três acertos seguidos na revisão tiram ele de lá. */
export async function recordAttempt(puzzle: Puzzle, clean: boolean, now = Date.now()): Promise<PuzzleRecord> {
  const old = await getData<PuzzleRecord>('puzzle', puzzle.id);
  const record: PuzzleRecord = {
    rating: puzzle.rating,
    themes: puzzle.themes,
    tries: (old?.tries ?? 0) + 1,
    fails: (old?.fails ?? 0) + (clean ? 0 : 1),
    first: old ? old.first : clean,
    clean,
    at: now,
  };
  if (!clean) {
    record.stage = 0;
    record.due = now + REVIEW_WAIT[0];
  } else if (old?.due !== undefined) {
    const stage = (old.stage ?? 0) + 1;
    if (stage < REVIEW_WAIT.length) {
      record.stage = stage;
      record.due = now + REVIEW_WAIT[stage];
    }
  }
  await putData('puzzle', puzzle.id, record);
  return record;
}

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

export interface ThemeStat {
  theme: string;
  seen: number;
  /** quantos o jogador acertou de primeira na primeira vez */
  solved: number;
}

/** Aproveitamento por tema, contando só a primeira tentativa em cada problema. */
export function themeStats(records: ReadonlyMap<string, PuzzleRecord>): ThemeStat[] {
  const stats = new Map<string, ThemeStat>();
  for (const record of records.values()) {
    for (const theme of record.themes) {
      const stat = stats.get(theme) ?? { theme, seen: 0, solved: 0 };
      stat.seen += 1;
      if (record.first) stat.solved += 1;
      stats.set(theme, stat);
    }
  }
  return [...stats.values()];
}
