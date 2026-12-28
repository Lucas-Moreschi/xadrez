import { Chess, type Color, type Move, type Square } from 'chess.js';
import { bestGain, captures, fullWorth, gainOf, PIECE_VALUE, threatsTo, type Worth } from '../chess/exchange';

/** Material mínimo entregue: uma torre por bispo ou cavalo. */
const SACRIFICE = 2;
/** Peça que só ficou para trás enquanto outra jogava: aí precisa ser uma peça inteira. */
const LEFT_BEHIND = 3;

/** Aqui peão vale zero: entregar um cavalo levando dois peões continua sendo sacrifício. */
const worth = (piece: string) => (piece === 'p' ? 0 : PIECE_VALUE[piece]);

/** As peças (não peões) de um lado que podem estar à mercê do outro: sem defesa, ou atacadas por algo que vale menos. */
function loose(chess: Chess, side: Color): Set<string> {
  const out = new Set<string>();
  const other = side === 'w' ? 'b' : 'w';
  const price = (piece: string) => (piece === 'k' ? 100 : PIECE_VALUE[piece]);
  for (const row of chess.board())
    for (const piece of row) {
      if (!piece || piece.color !== side || worth(piece.type) === 0) continue;
      const attackers = chess.attackers(piece.square, other);
      if (attackers.length === 0) continue;
      const cheapest = Math.min(...attackers.map((square) => price(chess.get(square)!.type)));
      if (cheapest < worth(piece.type) || chess.attackers(piece.square, side).length === 0) out.add(piece.square);
    }
  return out;
}

/**
 * O lance deixa o adversário ganhar uma peça? Desconta o que o próprio lance capturou
 * e o que dá para tomar de volta logo em seguida, na mesma casa ou em outra. Peão entregue não conta,
 * nem a peça em que ele acabou de se transformar.
 */
function givesUp(chess: Chess, move: Move): boolean {
  const won = move.captured ? worth(move.captured) : 0;
  chess.move(move);
  const squares = loose(chess, move.color);
  const gives =
    squares.size > 0 &&
    captures(chess).some((taking) => {
      const own = taking.to === move.to;
      const needed = won + (own ? SACRIFICE : LEFT_BEHIND);
      if (!squares.has(taking.to) || (own && move.promotion) || worth(taking.captured!) < needed) return false;
      chess.move(taking);
      const lost = worth(taking.captured!) - bestGain(chess, worth);
      chess.undo();
      return lost >= needed;
    });
  chess.undo();
  return gives;
}

/** Avanço de peão que só expulsa uma peça: ataca, sem capturar, sem dar xeque e sem promover. Nunca é um sacrifício. */
function kicks(chess: Chess, move: Move): boolean {
  if (move.piece !== 'p' || move.captured || move.promotion || /[+#]/.test(move.san)) return false;
  chess.move(move);
  const row = Number(move.to[1]) + (move.color === 'w' ? 1 : -1);
  const hits = [-1, 1].some((step) => {
    const target = chess.get((String.fromCharCode(move.to.charCodeAt(0) + step) + row) as never);
    return target && target.color !== move.color && target.type !== 'p';
  });
  chess.undo();
  return hits;
}

/**
 * O lance entrega uma peça por escolha? Troca não é sacrifício, porque o material volta.
 * Peça que já estava perdida também não: se todo lance legal perde material, ninguém ofereceu nada.
 */
export function isSacrifice(fenBefore: string, from: string, to: string, promotion?: string): boolean {
  const chess = new Chess(fenBefore);
  const played = find(chess, from, to, promotion);
  // Rei fugindo de xeque não escolheu nada: a peça ficou porque ele precisou sair.
  if (!played || (played.piece === 'k' && chess.inCheck())) return false;
  if (kicks(chess, played) || !givesUp(chess, played)) return false;
  return chess.moves({ verbose: true }).some((move) => move.san !== played.san && !givesUp(chess, move));
}

/** Quanto se perde na casa de chegada se o adversário tomar ali, já descontado o que o lance capturou. */
function lostAt(chess: Chess, move: Move, value: Worth): number {
  chess.move(move);
  const lost = Math.max(0, ...captures(chess).filter((taking) => taking.to === move.to).map((taking) => gainOf(chess, taking, value)));
  chess.undo();
  return lost - (move.captured ? value(move.captured) : 0);
}

const find = (chess: Chess, from: string, to: string, promotion?: string) =>
  chess.moves({ verbose: true }).find((move) => move.from === from && move.to === to && (move.promotion ?? '') === (promotion ?? move.promotion ?? ''));

/**
 * O lance põe uma peça que estava a salvo onde ela pode ser tomada com prejuízo, porque o material volta em outra casa?
 * É a combinação: na conta da casa parece um erro, e só quem viu o resto joga. Peça que já ia se perder não foi oferecida.
 */
export function isCombination(fenBefore: string, from: string, to: string, promotion?: string): boolean {
  const chess = new Chess(fenBefore);
  const move = find(chess, from, to, promotion);
  if (!move || move.piece === 'p' || move.piece === 'k' || threatsTo(chess, move.color).has(move.from as Square)) return false;
  return lostAt(chess, move, worth) >= SACRIFICE;
}

/** À primeira vista o lance perde material na casa em que a peça chega. */
export function looksLosing(fenBefore: string, from: string, to: string, promotion?: string): boolean {
  const chess = new Chess(fenBefore);
  const move = find(chess, from, to, promotion);
  return Boolean(move) && lostAt(chess, move!, fullWorth) >= 1;
}
