import { Chess, type Square } from 'chess.js';

// Treinos curtos de atenção: "O que está solto?", "É seguro capturar?" e "O que o adversário quer?".
// As posições vêm do banco de problemas e já saem conferidas pelo motor (tools/build-drills.mjs).
// Este arquivo não importa nada do app, porque a ferramenta (Node) usa as mesmas regras.

export const VALUE: Record<string, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 100 };

/** Uma captura possível e o que acontece na casa dela logo depois. */
export interface Capture {
  /** em UCI */
  move: string;
  to: string;
  attacker: string;
  target: string;
  /** o adversário pode retomar na mesma casa, sem se expor a xeque */
  recapture: boolean;
}

export function capturesOf(fen: string): Capture[] {
  const chess = new Chess(fen);
  return chess
    .moves({ verbose: true })
    .filter((move) => move.captured)
    .map((move) => ({
      move: move.from + move.to + (move.promotion ?? ''),
      to: move.to,
      attacker: move.piece,
      target: move.captured!,
      recapture: new Chess(move.after).moves({ verbose: true }).some((reply) => reply.to === move.to),
    }));
}

/**
 * As peças do adversário que dá para capturar sem ninguém retomar. Null quando a resposta seria discutível:
 * um peão solto, uma peça que só está solta para um dos atacantes, ou uma troca que ganha material mesmo com defesa.
 */
export function looseSquares(fen: string): string[] | null {
  const chess = new Chess(fen);
  if (chess.inCheck()) return null;
  const bySquare = new Map<string, Capture[]>();
  for (const capture of capturesOf(fen)) {
    if (chess.get(capture.to as Square) === undefined) return null; // en passant
    bySquare.set(capture.to, [...(bySquare.get(capture.to) ?? []), capture]);
  }
  const loose: string[] = [];
  for (const [square, list] of bySquare) {
    const free = list.filter((capture) => !capture.recapture);
    if (free.length === list.length) {
      if (list[0].target === 'p') return null;
      loose.push(square);
    } else if (free.length > 0 || list.some((capture) => VALUE[capture.attacker] < VALUE[capture.target])) return null;
  }
  return loose;
}

/** Por que uma captura dá certo ou dá errado. */
export type SafeReason = 'free' | 'gain' | 'defended' | 'mate' | 'trap';
/** Que ameaça é: mate, peça sem defesa ou peça que vale mais do que quem captura. */
export type ThreatKind = 'mate' | 'free' | 'gain';

export interface LooseDrill {
  fen: string;
  answer: string[];
}
export interface SafeDrill {
  fen: string;
  move: string;
  reason: SafeReason;
  /** o que vem depois da captura, em UCI */
  line: string[];
}
export interface ThreatDrill {
  /** a pessoa está na vez; a ameaça é do outro lado */
  fen: string;
  /** os lances da ameaça, em UCI; qualquer um serve */
  answer: string[];
  kind: ThreatKind;
  /** uma boa defesa, em UCI */
  defence: string;
}
/** Posição sem golpe, no formato de um problema: o adversário joga `setup` e todo lance de `good` serve. */
export interface QuietDrill {
  fen: string;
  setup: string;
  good: string[];
  rating: number;
}
export interface Drills {
  loose: LooseDrill[];
  safe: SafeDrill[];
  threat: ThreatDrill[];
  quiet: QuietDrill[];
}

export const isSafe = (drill: SafeDrill): boolean => drill.reason === 'free' || drill.reason === 'gain';

/** A mesma posição com a vez do outro lado: é assim que se vê uma ameaça. Null se isso não for uma posição legal. */
export function passTurn(fen: string): string | null {
  const parts = fen.split(' ');
  if (new Chess(fen).inCheck()) return null;
  parts[1] = parts[1] === 'w' ? 'b' : 'w';
  parts[3] = '-';
  try {
    return new Chess(parts.join(' ')).fen();
  } catch {
    return null;
  }
}

export const pieceCount = (fen: string): number => fen.split(' ')[0].replace(/[^a-z]/gi, '').length;

/** Sorteia uma rodada: quem está começando recebe tabuleiros com poucas peças; a lista sai da mais vazia à mais cheia. */
export function pickRound<T extends { fen: string }>(list: readonly T[], rating: number, count: number, seen: ReadonlySet<string>, random: () => number = Math.random): T[] {
  const sorted = [...list].sort((a, b) => pieceCount(a.fen) - pieceCount(b.fen));
  const size = Math.max(count, Math.ceil(sorted.length * 0.4));
  const start = Math.round(Math.max(0, Math.min(1, (rating - 400) / 700)) * (sorted.length - size));
  const pool = sorted.slice(start, start + size);
  const fresh = pool.filter((item) => !seen.has(item.fen));
  const from = fresh.length >= count ? fresh : pool;
  const order = from.map((item) => ({ item, at: random() })).sort((a, b) => a.at - b.at);
  return order
    .slice(0, count)
    .map(({ item }) => item)
    .sort((a, b) => pieceCount(a.fen) - pieceCount(b.fen));
}

let promise: Promise<Drills> | null = null;
export function loadDrills(): Promise<Drills> {
  promise ??= fetch(new URL('puzzles/drills.json', document.baseURI)).then((response) => {
    if (!response.ok) throw new Error('drills');
    return response.json() as Promise<Drills>;
  });
  promise.catch(() => (promise = null));
  return promise;
}
