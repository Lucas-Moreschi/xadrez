import type { EngineLine } from '../engine/uci';
import type { Side } from '../chess/clock';

/** Avaliação de uma posição, sempre do ponto de vista das brancas. */
export interface PositionEval {
  /** centésimos de peão; mate vira um número enorme, para tudo caber numa escala só */
  cp: number;
  /** mate em N lances (positivo: as brancas dão mate; 0: a posição já é mate) */
  mate?: number;
  /** melhor lance, em UCI */
  best?: string;
  /** continuação do motor, em UCI */
  pv?: string[];
  /** avaliação do segundo melhor lance, na mesma escala de `cp` */
  secondCp?: number;
}

export const MATE_CP = 10000;

/** Converte o que o motor devolve (ponto de vista de quem joga) para o ponto de vista das brancas. */
export function lineToEval(line: EngineLine, turn: Side): { cp: number; mate?: number } {
  const sign = turn === 'w' ? 1 : -1;
  if (line.mate !== undefined) {
    const mate = sign * line.mate;
    return { cp: mate > 0 ? MATE_CP - mate * 10 : -MATE_CP - mate * 10, mate };
  }
  return { cp: sign * (line.cp ?? 0) };
}

/**
 * Chance de vitória das brancas, de 0 a 100, a partir da avaliação.
 * É a curva que o Lichess ajustou em partidas reais: +1 de vantagem vale cerca de 59%, +3 cerca de 75%.
 */
export function winPercent(cp: number): number {
  if (cp >= MATE_CP - 1000) return 100;
  if (cp <= -MATE_CP + 1000) return 0;
  const clamped = Math.max(-1500, Math.min(1500, cp));
  return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * clamped)) - 1);
}

/** Chance de vitória do ponto de vista de um dos lados. */
export const winFor = (cp: number, side: Side): number => (side === 'w' ? winPercent(cp) : 100 - winPercent(cp));

/** Precisão de um lance (0 a 100) pela chance de vitória perdida com ele. Fórmula do Lichess. */
export function moveAccuracy(loss: number): number {
  return Math.max(0, Math.min(100, 103.1668 * Math.exp(-0.04354 * Math.max(0, loss)) - 3.1669));
}

/** "+1.3", "-0.4", "M3", "-M2". */
export function formatEval(ev: { cp: number; mate?: number }): string {
  if (ev.mate !== undefined) {
    if (ev.mate === 0) return '#';
    return `${ev.mate < 0 ? '-' : ''}M${Math.abs(ev.mate)}`;
  }
  const pawns = ev.cp / 100;
  const text = Math.abs(pawns) >= 10 ? pawns.toFixed(0) : pawns.toFixed(1);
  return pawns > 0 ? `+${text}` : text === '-0.0' ? '0.0' : text;
}
