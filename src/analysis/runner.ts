import { useSyncExternalStore } from 'react';
import { Chess } from 'chess.js';
import type { Side } from '../chess/clock';
import { parsePgn } from '../chess/pgn';
import { getEngine } from '../engine/uci';
import { getData, putData } from '../storage/data';
import { getGame, saveGame, type SavedGame } from '../storage/games';
import { digestOf } from './digest';
import { reviewGame, type GameAnalysis } from './review';
import { lineToEval, MATE_CP, type PositionEval } from './score';

export const QUICK_DEPTH = 12;
export const DEEP_DEPTH = 16;

/** Avalia uma posição. Posições terminadas não precisam do motor. */
export async function evaluatePosition(fen: string, depth: number, signal?: AbortSignal): Promise<PositionEval | null> {
  const chess = new Chess(fen);
  const turn = chess.turn() as Side;
  if (chess.isCheckmate()) return { cp: turn === 'w' ? -MATE_CP : MATE_CP, mate: 0 };
  if (chess.isStalemate() || chess.isInsufficientMaterial()) return { cp: 0 };
  const result = await getEngine('analysis').search(fen, { depth, multipv: 2 }, signal);
  if (!result || result.lines.length === 0) return null;
  const [first, second] = result.lines;
  return {
    ...lineToEval(first, turn),
    best: first.move,
    pv: first.pv.slice(0, 8),
    secondCp: second ? lineToEval(second, turn).cp : undefined,
  };
}

/** Avalia todas as posições de uma partida, da inicial à final. Devolve null se for cancelada. */
export async function analyzePositions(
  fens: readonly string[],
  depth: number,
  onProgress?: (done: number) => void,
  signal?: AbortSignal,
): Promise<PositionEval[] | null> {
  const out: PositionEval[] = [];
  for (let i = 0; i < fens.length; i++) {
    const ev = await evaluatePosition(fens[i], depth, signal);
    if (!ev || signal?.aborted) return null;
    out.push(ev);
    onProgress?.(i + 1);
  }
  return out;
}

export const loadAnalysis = (gameId: string) => getData<GameAnalysis>('analysis', gameId);

// ---------- Fila de análise ----------
// Fica fora dos componentes para continuar rodando enquanto o usuário navega pelo app.

export interface QueueState {
  /** partida sendo analisada agora */
  current: { gameId: string; done: number; total: number } | null;
  /** partidas esperando a vez */
  pending: string[];
  /** quantas análises já terminaram desde que a fila começou */
  finished: number;
  /** muda a cada análise concluída: telas que mostram análises recarregam quando isso muda */
  version: number;
}

let state: QueueState = { current: null, pending: [], finished: 0, version: 0 };
const depths = new Map<string, number>();
const listeners = new Set<() => void>();
let controller: AbortController | null = null;
let running = false;

function setState(next: QueueState) {
  state = next;
  for (const listener of [...listeners]) listener();
}

async function run() {
  if (running) return;
  running = true;
  try {
    while (state.pending.length > 0) {
      const [gameId, ...rest] = state.pending;
      setState({ ...state, pending: rest, current: { gameId, done: 0, total: 0 } });
      const game = await getGame(gameId);
      if (!game) continue;
      let analysis: GameAnalysis | null = null;
      try {
        const parsed = parsePgn(game.pgn);
        const fens = [parsed.startFen, ...parsed.moves.map((m) => m.fen)];
        controller = new AbortController();
        const depth = depths.get(gameId) ?? QUICK_DEPTH;
        const positions = await analyzePositions(
          fens,
          depth,
          (done) => setState({ ...state, current: { gameId, done, total: fens.length } }),
          controller.signal,
        );
        if (positions) {
          analysis = { gameId, depth, createdAt: Date.now(), positions };
          await putData('analysis', gameId, analysis);
          const review = reviewGame(parsed, analysis);
          const updated: SavedGame = {
            ...game,
            accuracy: { w: Math.round(review.w.accuracy * 10) / 10, b: Math.round(review.b.accuracy * 10) / 10 },
            digest: digestOf(parsed, review),
          };
          await saveGame(updated);
        }
      } catch {
        analysis = null; // PGN ilegível ou motor fora do ar: pula esta partida
      }
      depths.delete(gameId);
      setState({ ...state, current: null, finished: state.finished + (analysis ? 1 : 0), version: state.version + 1 });
    }
  } finally {
    running = false;
    controller = null;
    if (state.current) setState({ ...state, current: null });
  }
}

export const analysisQueue = {
  getState: () => state,
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
  /** Põe partidas na fila. Quem já está na fila ou em análise não entra de novo. */
  enqueue(gameIds: readonly string[], depth = QUICK_DEPTH) {
    const fresh = gameIds.filter((id) => !state.pending.includes(id) && state.current?.gameId !== id);
    if (fresh.length === 0) return;
    for (const id of fresh) depths.set(id, depth);
    setState({ ...state, pending: [...state.pending, ...fresh] });
    void run();
  },
  /** Para tudo: a análise em andamento e as que esperavam. */
  cancel() {
    setState({ ...state, pending: [] });
    controller?.abort();
  },
};

export function useAnalysisQueue(): QueueState {
  return useSyncExternalStore(analysisQueue.subscribe, analysisQueue.getState);
}
