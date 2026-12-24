// Movimento de uma peça sozinha no tabuleiro, para as primeiras lições ("capture todos os peões").
// Este arquivo não importa nada de propósito: a ferramenta que confere as lições (Node) usa o mesmo código.

export type CollectPiece = 'R' | 'B' | 'Q' | 'N' | 'K' | 'P';

const FILES = 'abcdefgh';
const toXY = (square: string): [number, number] => [FILES.indexOf(square[0]), Number(square[1]) - 1];
const toSquare = (x: number, y: number) => `${FILES[x]}${y + 1}`;
const inside = (x: number, y: number) => x >= 0 && x < 8 && y >= 0 && y < 8;

const LINES: Record<string, Array<[number, number]>> = {
  R: [[1, 0], [-1, 0], [0, 1], [0, -1]],
  B: [[1, 1], [1, -1], [-1, 1], [-1, -1]],
  Q: [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]],
};
const KNIGHT: Array<[number, number]> = [[1, 2], [2, 1], [2, -1], [1, -2], [-1, -2], [-2, -1], [-2, 1], [-1, 2]];

/**
 * Casas para onde a peça pode ir. `targets` são peões adversários parados (podem ser capturados);
 * `blocks` são peças próprias (não dá para passar por cima nem capturar).
 */
export function collectMoves(piece: CollectPiece, at: string, targets: readonly string[], blocks: readonly string[]): string[] {
  const [x, y] = toXY(at);
  const out: string[] = [];
  const isTarget = (s: string) => targets.includes(s);
  const isBlock = (s: string) => blocks.includes(s);

  if (piece === 'N' || piece === 'K') {
    const steps = piece === 'N' ? KNIGHT : LINES.Q;
    for (const [dx, dy] of steps) {
      if (!inside(x + dx, y + dy)) continue;
      const square = toSquare(x + dx, y + dy);
      if (!isBlock(square)) out.push(square);
    }
    return out;
  }
  if (piece === 'P') {
    // Peão branco: anda para a frente (duas casas na primeira vez) e captura na diagonal.
    if (inside(x, y + 1)) {
      const one = toSquare(x, y + 1);
      if (!isTarget(one) && !isBlock(one)) {
        out.push(one);
        const two = toSquare(x, y + 2);
        if (y === 1 && !isTarget(two) && !isBlock(two)) out.push(two);
      }
    }
    for (const dx of [-1, 1]) {
      if (!inside(x + dx, y + 1)) continue;
      const square = toSquare(x + dx, y + 1);
      if (isTarget(square)) out.push(square);
    }
    return out;
  }
  for (const [dx, dy] of LINES[piece]) {
    for (let i = 1; inside(x + dx * i, y + dy * i); i++) {
      const square = toSquare(x + dx * i, y + dy * i);
      if (isBlock(square)) break;
      out.push(square);
      if (isTarget(square)) break;
    }
  }
  return out;
}

/** Menor número de lances para capturar todos os alvos, ou null se for impossível (procura até `limit` lances). */
export function collectSolution(
  piece: CollectPiece,
  at: string,
  targets: readonly string[],
  blocks: readonly string[],
  limit = 12,
): number | null {
  const all = [...targets].sort();
  const key = (square: string, left: readonly string[]) => `${square}|${left.join(',')}`;
  let frontier: Array<{ at: string; left: string[] }> = [{ at, left: all }];
  const seen = new Set([key(at, all)]);
  for (let moves = 0; moves <= limit; moves++) {
    const next: typeof frontier = [];
    for (const state of frontier) {
      if (state.left.length === 0) return moves;
      for (const to of collectMoves(piece, state.at, state.left, blocks)) {
        const left = state.left.filter((s) => s !== to);
        const k = key(to, left);
        if (seen.has(k)) continue;
        seen.add(k);
        next.push({ at: to, left });
      }
    }
    frontier = next;
  }
  return null;
}

/** Posição (só a parte das peças do FEN) para desenhar a peça, os alvos e os bloqueios. */
export function collectFen(piece: CollectPiece, at: string, targets: readonly string[], blocks: readonly string[]): string {
  const rows: string[] = [];
  for (let y = 7; y >= 0; y--) {
    let row = '';
    let empty = 0;
    for (let x = 0; x < 8; x++) {
      const square = toSquare(x, y);
      const char = square === at ? piece : targets.includes(square) ? 'p' : blocks.includes(square) ? 'P' : '';
      if (!char) {
        empty++;
        continue;
      }
      if (empty) row += empty;
      empty = 0;
      row += char;
    }
    rows.push(row + (empty || ''));
  }
  return rows.join('/');
}
