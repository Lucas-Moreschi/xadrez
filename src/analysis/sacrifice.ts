import { Chess, type Color, type Move } from 'chess.js';

export const PIECE_VALUE: Record<string, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };

/** Material mínimo entregue: uma torre por bispo ou cavalo. */
const SACRIFICE = 2;

/** Aqui peão vale zero: entregar um cavalo levando dois peões continua sendo sacrifício. */
const worth = (piece: string) => (piece === 'p' ? 0 : PIECE_VALUE[piece]);

/** Quem retoma primeiro: a peça que vale menos, e o rei por último. */
const order = (piece: string) => (piece === 'k' ? 100 : PIECE_VALUE[piece]);

const captures = (chess: Chess): Move[] => chess.moves({ verbose: true }).filter((move) => move.captured);

/** Quanto se ganha com esta captura, contando as retomadas dos dois lados na mesma casa. */
function gainOf(chess: Chess, move: Move): number {
  chess.move(move);
  const replies = captures(chess).filter((reply) => reply.to === move.to);
  const reply = replies.sort((a, b) => order(a.piece) - order(b.piece))[0];
  const back = reply ? Math.max(0, gainOf(chess, reply)) : 0;
  chess.undo();
  return worth(move.captured!) - back;
}

/** O melhor ganho por captura nesta posição. Ninguém ganha mais do que vale a peça tomada, então as de menor valor nem são olhadas. */
function bestGain(chess: Chess): number {
  let best = 0;
  for (const move of captures(chess)) if (worth(move.captured!) > best) best = Math.max(best, gainOf(chess, move));
  return best;
}

/** As peças (não peões) de um lado que podem estar à mercê do outro: sem defesa, ou atacadas por algo que vale menos. */
function loose(chess: Chess, side: Color): Set<string> {
  const out = new Set<string>();
  const other = side === 'w' ? 'b' : 'w';
  for (const row of chess.board())
    for (const piece of row) {
      if (!piece || piece.color !== side || worth(piece.type) === 0) continue;
      const attackers = chess.attackers(piece.square, other);
      if (attackers.length === 0) continue;
      const cheapest = Math.min(...attackers.map((square) => order(chess.get(square)!.type)));
      if (cheapest < worth(piece.type) || chess.attackers(piece.square, side).length === 0) out.add(piece.square);
    }
  return out;
}

/**
 * O lance deixa o adversário ganhar uma peça? Desconta o que o próprio lance capturou
 * e o que dá para tomar de volta logo em seguida, na mesma casa ou em outra. Peão entregue não conta.
 */
function givesUp(chess: Chess, move: Move): boolean {
  const needed = SACRIFICE + (move.captured ? worth(move.captured) : 0);
  chess.move(move);
  const squares = loose(chess, move.color);
  const gives =
    squares.size > 0 &&
    captures(chess).some((taking) => {
      if (!squares.has(taking.to) || worth(taking.captured!) < needed) return false;
      chess.move(taking);
      const lost = worth(taking.captured!) - bestGain(chess);
      chess.undo();
      return lost >= needed;
    });
  chess.undo();
  return gives;
}

/**
 * O lance entrega uma peça por escolha? Troca não é sacrifício, porque o material volta.
 * Peça que já estava perdida também não: se todo lance legal perde material, ninguém ofereceu nada.
 */
export function isSacrifice(fenBefore: string, from: string, to: string): boolean {
  const chess = new Chess(fenBefore);
  const moves = chess.moves({ verbose: true });
  const played = moves.find((move) => move.from === from && move.to === to);
  if (!played || !givesUp(chess, played)) return false;
  return moves.some((move) => move !== played && !givesUp(chess, move));
}
