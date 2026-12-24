import { Chess, type Color, type Move, type Square } from 'chess.js';
import { bestGain, gainOf, PIECE_VALUE, threatsTo } from '../chess/exchange';
import { other, uciToMove } from '../chess/game';
import type { I18n, MessageKey } from '../i18n';
import { winFor, type PositionEval } from './score';

/** O porquê de um lance ruim, tirado da análise do motor, sem IA. */
export interface Explanation {
  kind: string;
  /** dados para montar a frase */
  data: Record<string, string | number>;
  /** a continuação que castiga o lance, em UCI, a partir da posição depois dele */
  punish: string[];
}

export interface ExplainInput {
  fenBefore: string;
  /** lance jogado, em UCI, com a promoção ("c7c8q") */
  move: string;
  before: PositionEval;
  after: PositionEval;
}

// Cada frase afirma só o que dá para conferir: ou é regra do jogo (esta peça alcança aquela),
// ou sai da linha do motor com a conta de material fechada. Na dúvida, a frase é geral.

/** Mate mais longo que isto não se conta em lances numa frase para iniciante. */
const LONG_MATE = 5;
/** Quanto a avaliação precisa cair, em centésimos de peão, para afirmar que uma peça se perde mais à frente. */
const SURE_COST = 150;

const value = (piece: string) => PIECE_VALUE[piece];
const gainOfMove = (move: Move) => (move.captured ? value(move.captured) : 0) + (move.promotion ? value(move.promotion) - 1 : 0);

interface Line {
  moves: Move[];
  /** quanto o material de `side` mudou até o fim da linha, já fechando a troca que ficou no meio */
  net: number;
  /** o mesmo, só com o que já aconteceu na linha: o melhor dos dois últimos saldos, para não contar troca pela metade */
  sure: number;
  /** o contrário: o pior dos dois últimos saldos */
  least: number;
}

/** Joga a linha do motor e faz a conta de material para um lado. */
function follow(fen: string, pv: readonly string[] | undefined, side: Color): Line {
  const chess = new Chess(fen);
  const moves: Move[] = [];
  let net = 0;
  const balance = [0];
  for (const uci of pv ?? []) {
    try {
      const move = chess.move(uciToMove(uci));
      moves.push(move);
      net += move.color === side ? gainOfMove(move) : -gainOfMove(move);
      balance.push(net);
    } catch {
      break;
    }
  }
  if (!chess.isGameOver()) net += (chess.turn() === side ? 1 : -1) * bestGain(chess);
  const end = balance.slice(-2);
  return { moves, net, sure: Math.max(...end), least: Math.min(...end) };
}

/** Dá para tomar de volta na casa em que esta captura aconteceu? */
const canRetake = (capture: Move) => new Chess(capture.after).moves({ verbose: true }).some((move) => move.to === capture.to);

/** As peças que a peça recém-chegada ataca de verdade: o rei, as que valem mais do que ela e as sem defesa. */
function targetsOf(move: Move): Array<{ square: Square; type: string }> {
  const chess = new Chess(move.after);
  const enemy = other(move.color);
  const price = value(move.promotion ?? move.piece);
  return chess
    .board()
    .flat()
    .filter((piece) => piece !== null && piece.color === enemy && piece.type !== 'p')
    .map((piece) => piece!)
    .filter((piece) => chess.attackers(piece.square, move.color).includes(move.to))
    .filter((piece) => piece.type === 'k' || value(piece.type) > price || chess.attackers(piece.square, enemy).length === 0);
}

/** O lance ataca duas peças de uma vez e, na linha do motor, a mesma peça captura uma delas em seguida. */
function forkIn(moves: readonly Move[]): Record<string, string> | null {
  const [first, , third] = moves;
  if (!first || !third?.captured || third.from !== first.to) return null;
  const targets = targetsOf(first);
  const taken = targets.find((piece) => piece.square === third.to);
  if (!taken || targets.length < 2) return null;
  const rest = targets.filter((piece) => piece !== taken).sort((a, b) => (b.type === 'k' ? 100 : value(b.type)) - (a.type === 'k' ? 100 : value(a.type)));
  return { san: first.san, by: first.promotion ?? first.piece, a: rest[0].type, b: taken.type };
}

/**
 * A peça que `side` perde de vez numa linha: a captura depois da qual o saldo fica negativo até o fim.
 * Só vale quando a conta fecha com ela; perda espalhada em várias trocas não tem uma peça para apontar.
 */
function lostPiece(moves: readonly Move[], side: Color, start: number): string | null {
  const balance: number[] = [];
  let sum = start;
  for (const move of moves) balance.push((sum += move.color === side ? gainOfMove(move) : -gainOfMove(move)));
  const at = moves.findIndex((move, i) => move.color !== side && move.captured && balance.slice(i).every((item) => item <= -2));
  // Só a perda próxima, e com lances depois dela para confirmar que a peça não volta.
  if (at < 0 || at > 4 || moves.length - at < 3) return null;
  const { captured, to } = moves[at];
  return captured !== 'p' && moves[at + 1].to !== to && -balance[balance.length - 1] >= value(captured!) - 1 ? captured! : null;
}

const promotionOf = (moves: readonly Move[], side: Color) => moves.findIndex((move) => move.color === side && move.promotion);

/** Onde estava, na posição de partida da linha, o peão que se promove no lance `at`. */
function pawnBefore(moves: readonly Move[], at: number): string {
  let square: string = moves[at].from;
  for (let i = at - 1; i >= 0; i--) if (moves[i].color === moves[at].color && moves[i].to === square) square = moves[i].from;
  return square;
}

/** O material que o lance deixou perder, na resposta do adversário. */
function explainLoss(before: Chess, move: Move, line: Line, bestNet: number, cost: number): Omit<Explanation, 'punish'> | null {
  const side = move.color;
  const net = gainOfMove(move) + line.net;
  const reply = line.moves[0];
  if (!reply) return null;
  const lost = -net;
  // Quanto da perda é culpa deste lance, e não de algo que já ia acontecer.
  const blame = bestNet - net;

  if (reply.captured && !reply.promotion) {
    const price = value(reply.captured);
    const least = Math.min(2, price);
    const main = lost >= least && blame >= least && lost <= price + 2 && gainOf(new Chess(move.after), reply) >= least;
    if (main) {
      const free = !canRetake(reply) && lost >= price - 1;
      const data = { piece: reply.captured, square: reply.to, by: reply.piece, from: reply.from, san: reply.san };
      if (reply.to === move.to) {
        if (move.captured) {
          const gap = price - value(move.captured);
          return gap > 0 && lost >= gap - 1 && !canRetake(reply) ? { kind: 'badTrade', data: { ...data, got: move.captured } } : null;
        }
        if (move.promotion) return null;
        return { kind: free ? 'enPrise' : 'enPriseTrade', data };
      }
      const threat = threatsTo(before, side).get(reply.to);
      if (threat) return { kind: 'ignored', data };
      const guarded = before.attackers(reply.to, side).includes(move.from);
      const guards = new Chess(move.after).attackers(reply.to, side).includes(move.to);
      if (guarded && !guards && free) return { kind: 'undefended', data: { ...data, mover: move.piece } };
      return { kind: 'nowTaken', data };
    }
  }

  const promotes = promotionOf(line.moves, other(side));
  if (promotes >= 0 && promotes <= 4 && lost >= 4 && blame >= 4) return { kind: 'promotes', data: { square: pawnBefore(line.moves, promotes) } };
  // Daqui para baixo a perda vem depois de alguns lances: a conta da linha e a avaliação precisam concordar.
  if (blame < 2 || cost < SURE_COST || gainOfMove(move) + line.sure > -2) return null;
  const fork = forkIn(line.moves);
  if (fork) return { kind: 'fork', data: fork };
  const gone = lostPiece(line.moves, side, gainOfMove(move));
  if (gone) return { kind: 'thenLoses', data: { san: reply.san, piece: gone } };
  return { kind: 'losesMaterial', data: { san: reply.san } };
}

/** O material que dava para ganhar com o melhor lance. */
function explainMissed(line: Line, move: Move, net: number, cost: number): Omit<Explanation, 'punish'> | null {
  const side = move.color;
  const best = line.moves[0];
  if (!best) return null;
  if (move.promotion && best.promotion && best.from === move.from && best.to === move.to) return { kind: 'wrongPromotion', data: { got: move.promotion, want: best.promotion } };
  if (line.net < 2 || line.net - net < 2 || cost < 100) return null;
  const promotes = promotionOf(line.moves, side);
  if (promotes === 0) return { kind: 'missedPromotionNow', data: { san: best.san } };
  if (best.captured && best.captured !== 'p' && line.net >= value(best.captured) - 1) {
    const free = !canRetake(best) && line.net >= value(best.captured);
    return { kind: free ? 'missedFree' : 'missedCapture', data: { san: best.san, piece: best.captured, square: best.to } };
  }
  const fork = forkIn(line.moves);
  if (fork) return { kind: 'missedFork', data: fork };
  if (promotes > 0 && promotes <= 4 && line.net >= 4) return { kind: 'missedPromotion', data: { san: best.san, square: pawnBefore(line.moves, promotes) } };
  if (line.least < 2 || cost < SURE_COST) return null;
  const won = lostPiece(line.moves, other(side), 0);
  if (won) return { kind: 'missedPiece', data: { san: best.san, piece: won } };
  return { kind: 'missedMaterial', data: { san: best.san } };
}

/** As perdas que acontecem já na resposta. Numa partida muito ganha a linha do motor entrega peças à toa, e só estas valem. */
const AT_ONCE = new Set(['enPrise', 'enPriseTrade', 'badTrade', 'ignored', 'undefended', 'nowTaken']);

/** Por que o lance foi ruim. Null se ele não foi ruim, ou se já não havia o que salvar. */
export function explainMove({ fenBefore, move: uci, before, after }: ExplainInput): Explanation | null {
  const chess = new Chess(fenBefore);
  const side = chess.turn();
  let move: Move;
  try {
    move = new Chess(fenBefore).move(uciToMove(uci));
  } catch {
    return null;
  }
  const board = new Chess(move.after);
  if (board.isCheckmate() || uci === before.best) return null;

  const sign = side === 'w' ? 1 : -1;
  const [cpBefore, cpAfter] = [sign * before.cp, sign * after.cp];
  const [winBefore, winAfter] = [winFor(before.cp, side), winFor(after.cp, side)];
  const mateFor = before.mate !== undefined ? sign * before.mate : 0; // positivo: quem jogou dava mate
  const mateNow = after.mate !== undefined ? sign * after.mate : 0;
  const punish = after.pv ?? [];
  const done = (kind: string, data: Explanation['data'] = {}): Explanation => ({ kind, data, punish });

  // 1. Empate por regra numa partida boa.
  if (board.isStalemate() || board.isInsufficientMaterial()) {
    if (winBefore < 70) return null;
    return done(board.isStalemate() ? 'stalemate' : 'noMaterial');
  }
  const drop = winBefore - winAfter;
  // 2. Mate: o que o lance permite e o que ele deixou passar. Mate longo só interessa se mudou a partida.
  if (mateNow < 0 && mateFor >= 0) {
    const mate = board.moves().find((san) => san.endsWith('#'));
    if (mate) return done('allowsMate1', { san: mate });
    const first = follow(move.after, punish.slice(0, 1), side).moves[0];
    if (first && (drop >= 5 || mateNow >= -3)) return done(mateNow < -LONG_MATE ? 'allowsMateLong' : 'allowsMate', { n: -mateNow, san: first.san });
    return null;
  }
  if (mateFor > 0 && before.best) {
    const best = follow(fenBefore, [before.best], side).moves[0];
    if (best && mateFor === 1) return done('missedMate1', { san: best.san });
    if (mateNow > 0) return null;
    if (best && (drop >= 5 || mateFor === 2)) return done(mateFor > LONG_MATE ? 'missedMateLong' : 'missedMate', { n: mateFor, san: best.san });
  }
  if (mateFor < 0) return null;

  // 3. Material perdido ou deixado de ganhar.
  // Com a partida muito ganha a chance de vitória quase não cai, mas entregar uma peça ainda merece o aviso.
  const stillWon = cpBefore - cpAfter >= 250 && cpAfter >= 500;
  if (drop < 5 && !stillWon) return null;
  const line = follow(move.after, punish, side);
  const best = follow(fenBefore, before.pv, side);
  const net = gainOfMove(move) + line.net;
  const cost = cpBefore - cpAfter;
  const loss = explainLoss(chess, move, line, best.net, cost);
  if (drop < 5) return loss && net <= -3 && AT_ONCE.has(loss.kind) ? done(loss.kind, { ...loss.data, still: 1 }) : null;
  if (loss) return done(loss.kind, loss.data);
  // Numa posição já perdida, a captura que "dava" não mudaria nada.
  const missed = winBefore >= 25 ? explainMissed(best, move, net, cost) : null;
  if (missed) return done(missed.kind, missed.data);

  // 4. Nada de concreto: o que mudou na posição, e a resposta a temer.
  const reply = line.moves[0]?.san;
  // Sem a dama do outro lado o rei já não precisa tanto do roque.
  const queened = board.board().flat().some((piece) => piece?.type === 'q' && piece.color !== side);
  const rights = (fen: string) => (fen.split(' ')[2].match(side === 'w' ? /[KQ]/g : /[kq]/g) ?? []).length;
  if (rights(fenBefore) > 0 && rights(move.after) === 0 && !move.san.startsWith('O-O') && move.piece === 'k' && queened) return done('noCastle');
  const kind =
    winBefore >= 60 && winAfter >= 60 ? 'lessAhead' : winBefore >= 62 && winAfter >= 40 ? 'evenAgain' : winBefore < 40 ? 'evenWorse' : winAfter < 40 ? 'nowWorse' : 'better';
  return done(kind, { ...(net >= 0 && !line.moves[0]?.captured && kind !== 'evenWorse' ? { safe: 1 } : {}), ...(reply ? { reply } : {}) });
}

/** A frase pronta, no idioma da pessoa. */
export function explainText({ kind, data }: Explanation, { t, san }: Pick<I18n, 't' | 'san'>): string {
  const named: Record<string, string | number> = {};
  for (const [key, item] of Object.entries(data)) {
    if (key === 'san' || key === 'reply') named[key] = san(String(item));
    else if (['piece', 'by', 'a', 'b', 'mover', 'got', 'want'].includes(key)) named[key] = t(`explain.${key === 'got' || key === 'want' ? 'one' : 'the'}.${item}` as MessageKey);
    else named[key] = item;
  }
  const text = (data.safe ? `${t('explain.safe')} ` : '') + t(`explain.${kind}` as MessageKey, named);
  const tail = data.reply ? ` ${t('explain.reply', named)}` : data.still ? ` ${t('explain.still')}` : '';
  return text.charAt(0).toUpperCase() + text.slice(1) + tail;
}
