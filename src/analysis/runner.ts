import { useSyncExternalStore } from 'react';
import { Chess } from 'chess.js';
import type { Side } from '../chess/clock';
import { parsePgn, uciOf, type ParsedGame } from '../chess/pgn';
import { EngineError, getEngine } from '../engine/uci';
import { deleteData, getData, putData } from '../storage/data';
import { getGame, updateGame } from '../storage/games';
import { summaryOf } from './digest';
import { reviewGame, type GameAnalysis } from './review';
import { lineToEval, MATE_CP, winFor, type PositionEval } from './score';

export const QUICK_DEPTH = 12;
export const DEEP_DEPTH = 16;
/** Quanto mais fundo se olha um lance antes de lhe dar o selo de brilhante, ou de aceitar que o melhor lance perdia. */
const RECHECK = 5;

/** Avalia uma posição. Posições terminadas não precisam do motor. */
export async function evaluatePosition(fen: string, depth: number, signal?: AbortSignal): Promise<PositionEval | null> {
  const chess = new Chess(fen);
  const turn = chess.turn() as Side;
  if (chess.isCheckmate()) return { cp: turn === 'w' ? -MATE_CP : MATE_CP, mate: 0 };
  if (chess.isStalemate() || chess.isInsufficientMaterial()) return { cp: 0 };
  const look = () => getEngine('analysis').search(fen, { depth, multipv: 2 }, signal);
  // O motor caiu no meio: vale uma segunda tentativa, com um motor novo. Se nem carregou, não.
  const result = await look().catch((error) => {
    if (error instanceof EngineError && error.code !== 'load' && !signal?.aborted) return look();
    throw error;
  });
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

/**
 * Olha de novo, mais fundo, os poucos lances em que a primeira busca pode ter se enganado:
 * o candidato a brilhante e o "melhor lance" depois do qual a posição desabou.
 */
export async function recheck(parsed: ParsedGame, analysis: GameAnalysis, signal?: AbortSignal): Promise<GameAnalysis | null> {
  const { moves, positions: seen } = reviewGame(parsed, analysis);
  const positions = [...analysis.positions];
  const fens = [parsed.startFen, ...parsed.moves.map((move) => move.fen)];
  for (const { ply, side, class: kind } of moves) {
    const [before, after] = [seen[ply - 1], seen[ply]];
    const fell = before.best === uciOf(parsed.moves[ply - 1]) && winFor(before.cp, side) - winFor(after.cp, side) >= 10;
    if (kind !== 'brilliant' && !fell) continue;
    for (const at of [ply - 1, ply]) {
      const deeper = await evaluatePosition(fens[at], analysis.depth + RECHECK, signal);
      if (!deeper || signal?.aborted) return null;
      positions[at] = deeper;
    }
  }
  return { ...analysis, positions };
}

export const loadAnalysis = (gameId: string) => getData<GameAnalysis>('analysis', gameId);

// ---------- Fila de análise ----------
// Fica fora dos componentes para continuar rodando enquanto o usuário navega pelo app.

/** "engine": o motor não carregou ou travou; "pgn": o texto da partida não pôde ser lido. */
export type AnalysisFailure = 'engine' | 'pgn';

export interface QueueState {
  /** partida sendo analisada agora */
  current: { gameId: string; done: number; total: number } | null;
  /** partidas esperando a vez */
  pending: string[];
  /** quantas análises já terminaram desde que a fila começou */
  finished: number;
  /** muda a cada análise concluída: telas que mostram análises recarregam quando isso muda */
  version: number;
  /** partidas que não deram certo, e por quê. Pedir de novo (enqueue) tira daqui */
  failed: Record<string, AnalysisFailure>;
}

const KEY = 'xadrez.analise.fila';
const LOCK = 'xadrez-analise';

let state: QueueState = { current: null, pending: [], finished: 0, version: 0, failed: {} };
const depths = new Map<string, number>();
const listeners = new Set<() => void>();
let controller: AbortController | null = null;
let running = false;

function setState(next: QueueState) {
  const moved = next.pending !== state.pending || next.current?.gameId !== state.current?.gameId;
  state = next;
  if (moved) persist();
  for (const listener of [...listeners]) listener();
}

/** Guarda o que falta fazer, para continuar depois que a pessoa fechar e abrir o app. */
function persist() {
  const left = [...(state.current ? [state.current.gameId] : []), ...state.pending];
  try {
    if (left.length === 0) localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, JSON.stringify(left.map((id) => [id, depths.get(id) ?? QUICK_DEPTH])));
  } catch {
    // sem localStorage a fila só não sobrevive ao fechamento
  }
}

/** Analisa uma partida e guarda o resultado. Null: deu certo, foi cancelada ou não existe mais. */
async function analyzeGame(gameId: string, signal: AbortSignal): Promise<AnalysisFailure | null> {
  const game = await getGame(gameId);
  if (!game) return null;
  let parsed: ParsedGame;
  try {
    parsed = parsePgn(game.pgn);
  } catch {
    return 'pgn';
  }
  const fens = [parsed.startFen, ...parsed.moves.map((m) => m.fen)];
  const depth = depths.get(gameId) ?? QUICK_DEPTH;
  try {
    const positions = await analyzePositions(fens, depth, (done) => !signal.aborted && setState({ ...state, current: { gameId, done, total: fens.length } }), signal);
    const analysis = positions && (await recheck(parsed, { gameId, depth, createdAt: Date.now(), positions }, signal));
    if (signal.aborted) return null;
    if (!analysis) return 'engine';
    if (!(await getGame(gameId))) return null; // apagada enquanto era analisada
    await putData('analysis', gameId, analysis);
    const summary = summaryOf(parsed, reviewGame(parsed, analysis));
    if (!(await updateGame(gameId, (now) => ({ ...now, ...summary })))) await deleteData('analysis', gameId);
    return null;
  } catch {
    return signal.aborted ? null : 'engine';
  }
}

async function run() {
  if (running) return;
  running = true;
  try {
    while (state.pending.length > 0) {
      const [gameId, ...rest] = state.pending;
      const { signal } = (controller = new AbortController());
      setState({ ...state, pending: rest, current: { gameId, done: 0, total: 0 } });
      const failure = await analyzeGame(gameId, signal);
      depths.delete(gameId);
      const failed = failure ? { ...state.failed, [gameId]: failure } : state.failed;
      // Sem motor nenhuma das outras vai funcionar: elas param aqui, esperando a pessoa tentar de novo.
      const stuck = failure === 'engine' && getEngine('analysis').dead;
      if (stuck) for (const id of state.pending) failed[id] = 'engine';
      setState({
        ...state,
        current: null,
        pending: stuck ? [] : state.pending,
        failed,
        finished: state.finished + (failure || signal.aborted ? 0 : 1),
        version: state.version + 1,
      });
    }
  } finally {
    running = false;
    controller = null;
    if (state.current) setState({ ...state, current: null });
  }
}

/** Segura a trava enquanto analisa, para outra aba não retomar a mesma fila ao abrir. */
function start() {
  if (running) return;
  if (typeof navigator !== 'undefined' && navigator.locks) void navigator.locks.request(LOCK, { ifAvailable: true }, () => run());
  else void run();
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
    const failed = Object.fromEntries(Object.entries(state.failed).filter(([id]) => !fresh.includes(id)));
    setState({ ...state, pending: [...state.pending, ...fresh], failed });
    start();
  },
  /** Para uma partida só ou, sem dizer qual, tudo: a análise em andamento e as que esperavam. */
  cancel(gameId?: string) {
    if (!gameId || state.pending.includes(gameId)) setState({ ...state, pending: gameId ? state.pending.filter((id) => id !== gameId) : [] });
    if (!gameId || state.current?.gameId === gameId) controller?.abort();
  },
  /** Tenta de novo as que falharam por causa do motor. */
  retry() {
    this.enqueue(Object.keys(state.failed).filter((id) => state.failed[id] === 'engine'));
  },
};

/** Continua a fila que ficou pela metade quando o app fechou. Se outra aba já está cuidando dela, não faz nada. */
export async function resumeQueue(): Promise<void> {
  const load = () => {
    let saved: Array<[string, number]> = [];
    try {
      saved = JSON.parse(localStorage.getItem(KEY) ?? '[]') as Array<[string, number]>;
    } catch {
      // guardado ilegível: começa vazia
    }
    if (Array.isArray(saved)) for (const [id, depth] of saved) analysisQueue.enqueue([id], depth);
  };
  if (navigator.locks) await navigator.locks.request(LOCK, { ifAvailable: true }, (lock) => lock && setTimeout(load));
  else load();
}
if (typeof window !== 'undefined') void resumeQueue();

export function useAnalysisQueue(): QueueState {
  return useSyncExternalStore(analysisQueue.subscribe, analysisQueue.getState);
}
