import { useEffect, useRef, useState } from 'react';
import { Chess } from 'chess.js';
import { positionKey } from '../explore/explorer';

// Tabela de finais (Syzygy, API pública do Lichess): o resultado exato de qualquer posição com até 7 peças.
// Só a posição é enviada. Sem conexão tudo aqui devolve null, e quem julga continua sendo o motor.

/** Com jogo perfeito dos dois lados, já contando a regra dos 50 lances. */
export type Result = 'win' | 'draw' | 'loss';

export interface TableMove {
  san: string;
  /** o resultado para quem joga o lance */
  result: Result;
  /** lances até o mate, quando a tabela sabe */
  mate: number | null;
}
export interface TableEntry {
  /** para quem está na vez */
  result: Result;
  mate: number | null;
  /** do melhor para o pior */
  moves: TableMove[];
}

const MAX_PIECES = 7;
const TIMEOUT = 6000;
const RANK: Record<Result, number> = { win: 2, draw: 1, loss: 0 };
const FLIP: Record<Result, Result> = { win: 'loss', draw: 'draw', loss: 'win' };

/** A tabela cobre até 7 peças, contando os reis, sem direito a roque. */
export function inTable(fen: string): boolean {
  const [placement, , castling] = fen.split(' ');
  return castling === '-' && placement.replace(/[^a-z]/gi, '').length <= MAX_PIECES;
}

/** "cursed-win" é uma vitória que esbarra nos 50 lances: na prática, empate. */
function resultOf(category: string): Result | null {
  if (category === 'win' || category === 'syzygy-win' || category === 'maybe-win') return 'win';
  if (category === 'loss' || category === 'syzygy-loss' || category === 'maybe-loss') return 'loss';
  return category === 'draw' || category === 'cursed-win' || category === 'blessed-loss' ? 'draw' : null;
}

interface RawEntry {
  category: string;
  dtm?: number | null;
  moves?: Array<{ san: string; category: string; dtm?: number | null }>;
}

export function readEntry(raw: RawEntry): TableEntry | null {
  const result = resultOf(raw.category);
  if (!result) return null;
  const mateIn = (plies: number | null | undefined, value: Result) => (value !== 'draw' && typeof plies === 'number' && plies !== 0 ? Math.ceil(Math.abs(plies) / 2) : null);
  const moves: TableMove[] = [];
  for (const move of raw.moves ?? []) {
    // a categoria vem do ponto de vista de quem joga depois
    const theirs = resultOf(move.category);
    if (!theirs) return null;
    const mine = FLIP[theirs];
    const plies = typeof move.dtm === 'number' ? Math.abs(move.dtm) + 1 : null;
    moves.push({ san: move.san, result: mine, mate: mateIn(plies, mine) });
  }
  // a ordenação é estável: dentro do mesmo resultado vale a ordem da tabela, do melhor para o pior
  moves.sort((a, b) => RANK[b.result] - RANK[a.result]);
  return { result, mate: mateIn(raw.dtm, result), moves };
}

const cache = new Map<string, Promise<TableEntry | null>>();

/** O que a tabela diz da posição. Null quando ela não cobre a posição ou não respondeu. */
export function probe(fen: string): Promise<TableEntry | null> {
  if (!inTable(fen)) return Promise.resolve(null);
  // A contagem para o empate por 50 lances vai junto: perto do fim dela, uma vitória lenta já não é vitória.
  const key = `${positionKey(fen)} ${Number(fen.split(' ')[4]) || 0}`;
  let promise = cache.get(key);
  if (!promise) {
    promise = fetch(`https://tablebase.lichess.ovh/standard?fen=${encodeURIComponent(`${key} 1`.replace(/ /g, '_'))}`, { signal: AbortSignal.timeout(TIMEOUT) })
      .then((response) => (response.ok ? (response.json() as Promise<RawEntry>) : Promise.reject(new Error(String(response.status)))))
      .then(readEntry);
    // uma falha não fica guardada: a próxima consulta tenta de novo
    promise = promise.catch(() => (cache.delete(key), null));
    cache.set(key, promise);
  }
  return promise;
}

export interface Verdict {
  san: string;
  /** o que a pessoa tinha antes do lance e o que ficou depois */
  before: Result;
  after: Result;
  kept: boolean;
  /** lances que mantinham o resultado */
  better: string[];
}

export function judgeMove(entry: TableEntry, san: string): Verdict | null {
  const move = entry.moves.find((item) => item.san === san);
  if (!move) return null;
  return {
    san,
    before: entry.result,
    after: move.result,
    kept: RANK[move.result] >= RANK[entry.result],
    better: entry.moves.filter((item) => item.result === entry.result).map((item) => item.san),
  };
}

/**
 * Acompanha uma partida de treino: para cada lance da pessoa que a tabela cobre, se ele manteve o resultado.
 * A chave é o número do lance na partida (0 é o primeiro).
 */
export function useVerdicts(startFen: string, moves: readonly string[], side: 'w' | 'b', enabled: boolean): ReadonlyMap<number, Verdict> {
  const [verdicts, setVerdicts] = useState<ReadonlyMap<number, Verdict>>(new Map());
  const current = useRef(moves);
  current.current = moves;

  useEffect(() => {
    // voltar um lance ou recomeçar apaga o julgamento do que foi desfeito
    setVerdicts((map) => ([...map.keys()].some((ply) => ply >= moves.length) ? new Map([...map].filter(([ply]) => ply < moves.length)) : map));
    if (!enabled) return;
    const chess = new Chess(startFen);
    for (const san of moves.slice(0, -1)) chess.move(san);
    const mover = chess.turn();
    const before = chess.fen();
    const ply = moves.length - 1;
    if (ply >= 0) chess.move(moves[ply]);
    // na vez da pessoa, já adianta a consulta: o julgamento do próximo lance sai na hora
    if (ply < 0 || mover !== side) return void (chess.isGameOver() || probe(chess.fen()));
    void probe(before).then((entry) => {
      const verdict = entry && judgeMove(entry, moves[ply]);
      if (!verdict || moves.some((san, index) => current.current[index] !== san)) return;
      setVerdicts((map) => new Map(map).set(ply, verdict));
    });
  }, [startFen, moves, side, enabled]);

  return verdicts;
}
