import { Chess } from 'chess.js';
import type { GameAnalysis, GameReview, MoveReview } from '../analysis/review';
import { formatEval, winFor, type PositionEval } from '../analysis/score';
import { uciToMove } from '../chess/game';
import type { ParsedGame } from '../chess/pgn';
import { moveNumberOf } from '../chess/position';
import type { Side } from '../chess/clock';
import type { SavedGame } from '../storage/games';

// O treinador não calcula nada: ele recebe os fatos que o motor já calculou aqui no aparelho
// e só os explica em palavras. Este arquivo monta esses fatos.

const NAMES: Record<string, string> = { k: 'K', q: 'Q', r: 'R', b: 'B', n: 'N', p: 'P' };

/** Lista das peças por casa ("White: Kg1, Qd1, ..."), para o modelo não depender de ler o FEN. */
export function pieceList(fen: string): { white: string; black: string } {
  const chess = new Chess(fen);
  const sides: Record<'w' | 'b', string[]> = { w: [], b: [] };
  for (const row of chess.board()) {
    for (const piece of row) {
      if (piece) sides[piece.color].push(`${NAMES[piece.type]}${piece.square}`);
    }
  }
  const order = 'KQRBNP';
  const sort = (list: string[]) => list.sort((a, b) => order.indexOf(a[0]) - order.indexOf(b[0])).join(', ');
  return { white: sort(sides.w), black: sort(sides.b) };
}

/** Linha do motor em notação comum (inglesa), a partir de uma posição. */
export function lineSan(fen: string, pv: readonly string[] | undefined, max = 6): string[] {
  if (!pv) return [];
  const chess = new Chess(fen);
  const out: string[] = [];
  for (const uci of pv.slice(0, max)) {
    try {
      out.push(chess.move(uciToMove(uci)).san);
    } catch {
      break;
    }
  }
  return out;
}

const fenAt = (parsed: ParsedGame, ply: number) => (ply === 0 ? parsed.startFen : parsed.moves[ply - 1].fen);
/** De que lado a pessoa jogou, para o treinador não falar de um lance do adversário como se fosse dela. */
const playerOf = (side: Side | undefined) => (side ? (side === 'w' ? 'White' : 'Black') : 'unknown (do not assume either side is the player)');
const evalText = (position: PositionEval | undefined) => (position ? formatEval(position) : undefined);

/** Fatos sobre um lance jogado: a posição antes dele, o que o motor preferia e o que acontece depois. */
export function moveFacts(parsed: ParsedGame, analysis: GameAnalysis, review: GameReview, ply: number, player?: Side) {
  const move = review.moves[ply - 1];
  const before = analysis.positions[ply - 1];
  const after = analysis.positions[ply];
  const fenBefore = fenAt(parsed, ply - 1);
  const fenAfter = fenAt(parsed, ply);
  return {
    positionBeforeMove: { fen: fenBefore, ...pieceList(fenBefore) },
    player: playerOf(player),
    mover: move.side === 'w' ? 'White' : 'Black',
    moveNumber: moveNumberOf(parsed.startFen, ply).number,
    played: move.san,
    classification: move.class,
    phase: move.phase,
    opening: review.opening?.name.en,
    evalBefore: evalText(before),
    evalAfter: evalText(after),
    winBefore: Math.round(winFor(before.cp, move.side)),
    winAfter: Math.round(winFor(after.cp, move.side)),
    engineBest: move.bestSan,
    engineLineFromBest: lineSan(fenBefore, before.pv),
    engineLineAfterPlayed: lineSan(fenAfter, after.pv),
    previousMove: ply >= 2 ? review.moves[ply - 2].san : undefined,
  };
}

/** Fatos sobre a posição atual, para perguntas livres. */
export function positionFacts(parsed: ParsedGame, analysis: GameAnalysis, review: GameReview, ply: number, player?: Side) {
  const fen = fenAt(parsed, ply);
  const here = analysis.positions[ply];
  return {
    position: { fen, ...pieceList(fen) },
    player: playerOf(player),
    sideToMove: fen.split(' ')[1] === 'w' ? 'White' : 'Black',
    moveNumber: moveNumberOf(parsed.startFen, ply + 1).number,
    opening: review.opening?.name.en,
    eval: evalText(here),
    engineBest: lineSan(fen, here?.pv, 1)[0],
    engineLine: lineSan(fen, here?.pv),
    lastMove: ply > 0 ? { san: review.moves[ply - 1].san, classification: review.moves[ply - 1].class } : undefined,
    movesSoFar: parsed.moves
      .slice(0, ply)
      .map((m) => m.san)
      .join(' '),
  };
}

/** Fatos sobre a partida inteira: precisão, e os momentos em que mais se perdeu. */
export function gameFacts(game: SavedGame, parsed: ParsedGame, analysis: GameAnalysis, review: GameReview) {
  const mine = game.userColor;
  const key = (move: MoveReview) => (mine ? move.side === mine : true) && move.loss >= 8;
  const moments = review.moves
    .filter(key)
    .sort((a, b) => b.loss - a.loss)
    .slice(0, 5)
    .sort((a, b) => a.ply - b.ply)
    .map((move) => {
      const fenBefore = fenAt(parsed, move.ply - 1);
      return {
        moveNumber: moveNumberOf(parsed.startFen, move.ply).number,
        mover: move.side === 'w' ? 'White' : 'Black',
        played: move.san,
        classification: move.class,
        phase: move.phase,
        winBefore: Math.round(winFor(analysis.positions[move.ply - 1].cp, move.side)),
        winAfter: Math.round(winFor(analysis.positions[move.ply].cp, move.side)),
        engineBest: move.bestSan,
        engineLineFromBest: lineSan(fenBefore, analysis.positions[move.ply - 1].pv, 4),
        engineLineAfterPlayed: lineSan(fenAt(parsed, move.ply), analysis.positions[move.ply].pv, 4),
        positionBeforeMove: pieceList(fenBefore),
      };
    });
  const summary = (side: 'w' | 'b') => ({
    accuracy: review[side].accuracy === null ? undefined : Math.round(review[side].accuracy),
    blunders: review[side].counts.blunder,
    mistakes: review[side].counts.mistake,
    inaccuracies: review[side].counts.inaccuracy,
    accuracyByPhase: {
      opening: review[side].phases.open.accuracy === null ? undefined : Math.round(review[side].phases.open.accuracy!),
      middlegame: review[side].phases.mid.accuracy === null ? undefined : Math.round(review[side].phases.mid.accuracy!),
      endgame: review[side].phases.end.accuracy === null ? undefined : Math.round(review[side].phases.end.accuracy!),
    },
  });
  return {
    player: mine ? playerOf(mine) : 'unknown (comment on both sides)',
    result: game.result,
    endedBy: game.reason,
    opening: review.opening?.name.en,
    totalMoves: Math.ceil(parsed.moves.length / 2),
    white: summary('w'),
    black: summary('b'),
    keyMoments: moments,
  };
}
