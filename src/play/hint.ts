import type { Chess, Square } from 'chess.js';
import type { Side } from '../chess/clock';
import { captures, gainOf, passTurn, PIECE_VALUE } from '../chess/exchange';
import { other, uciToMove } from '../chess/game';
import type { I18n, MessageKey } from '../i18n';
import { hangingPiece } from './material';

/** Texto com dados: a chave e o que entra nela. */
export interface Say {
  key: MessageKey;
  /** nomes de peça vão como "the:q" (a dama) ou "your:q" (sua dama) */
  data?: Record<string, string | number>;
}

export function sayText({ t }: I18n, { key, data }: Say): string {
  const words = Object.entries(data ?? {}).map(([name, value]) => {
    const piece = /^(the|your|name):([pnbrqk])$/.exec(String(value));
    return [name, piece ? t(`${piece[1] === 'the' ? 'explain.the' : piece[1]}.${piece[2]}` as MessageKey) : value] as const;
  });
  return t(key, Object.fromEntries(words));
}

/** A peça da pessoa que está em perigo: quem ataca, de onde, e o que dá para fazer. */
export function dangerOf(chess: Chess, side: Side): { square: Square; from: Square; warn: Say; advice: Say } | null {
  const piece = hangingPiece(chess, side);
  const board = piece && passTurn(chess);
  if (!piece || !board) return null;
  const [taking] = captures(board)
    .filter((move) => move.to === piece.square)
    .sort((a, b) => gainOf(board, b) - gainOf(board, a));
  if (!taking) return null;
  const canTake = captures(chess).some((move) => move.to === taking.from && gainOf(chess, move) >= 0);
  // Defender só resolve quando quem ataca vale tanto quanto a peça, ou mais.
  const canGuard = PIECE_VALUE[taking.piece] >= PIECE_VALUE[piece.type] || taking.piece === 'k';
  return {
    square: piece.square,
    from: taking.from,
    warn: { key: 'danger.warn', data: { by: `the:${taking.piece}`, from: taking.from, piece: `your:${piece.type}`, square: piece.square } },
    advice: { key: canTake ? 'danger.take' : canGuard ? 'danger.guard' : 'danger.leave', data: { by: `the:${taking.piece}` } },
  };
}

/** Por que o lance sugerido é bom, com o que dá para ver no tabuleiro. */
export function whyMove(chess: Chess, uci: string, mate?: number): Say {
  const side = chess.turn();
  const danger = hangingPiece(chess, side);
  const move = chess.moves({ verbose: true }).find((item) => item.from + item.to + (item.promotion ?? '') === uci || item.from + item.to === uci);
  if (!move) return { key: 'why.best' };
  if (move.san.endsWith('#')) return { key: 'why.mate' };
  if (mate !== undefined && mate > 0) return { key: 'why.mateIn', data: { n: mate } };
  if (move.promotion) return { key: 'why.promote', data: { piece: `name:${move.promotion}` } };
  if (move.captured) return { key: gainOf(chess, move) > 0 ? 'why.win' : 'why.trade', data: { piece: `the:${move.captured}` } };
  if (/^O-O/.test(move.san)) return { key: 'why.castle' };

  chess.move(uciToMove(uci.length > 4 ? uci : move.from + move.to));
  const stillInDanger = hangingPiece(chess, side);
  const target = hangingPiece(chess, other(side));
  chess.undo();
  if (danger && !stillInDanger) return danger.square === move.from ? { key: 'why.escape', data: { piece: `your:${danger.type}` } } : { key: 'why.guard', data: { piece: `your:${danger.type}`, square: danger.square } };
  if (target && target.type !== 'p') return { key: 'why.attack', data: { piece: `the:${target.type}`, square: target.square } };
  if (move.san.endsWith('+')) return { key: 'why.check' };
  const home = side === 'w' ? '1' : '8';
  if ((move.piece === 'n' || move.piece === 'b') && move.from[1] === home) return { key: 'why.develop' };
  if (move.piece === 'p' && /^[de][45]$/.test(move.to)) return { key: 'why.center' };
  return { key: 'why.best' };
}

