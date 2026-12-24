import type { KeyboardEvent } from 'react';
import type { MoveReview } from '../analysis/review';
import { winPercent, type PositionEval } from '../analysis/score';

interface Props {
  positions: readonly PositionEval[];
  moves: readonly MoveReview[];
  /** posição mostrada no tabuleiro (0 = inicial) */
  current: number;
  onSelect: (ply: number) => void;
  label: string;
  /** a posição de um lance em palavras, para o leitor de tela */
  describe: (ply: number) => string;
}

const HEIGHT = 100;

/** A partida inteira num gráfico: a área clara é a chance de vitória das brancas a cada lance. */
export function EvalGraph({ positions, moves, current, onSelect, label, describe }: Props) {
  const last = Math.max(1, positions.length - 1);
  const x = (ply: number) => (ply / last) * 100;
  const y = (ply: number) => HEIGHT - winPercent(positions[ply].cp);
  const line = positions.map((_, ply) => `${x(ply).toFixed(2)},${y(ply).toFixed(2)}`).join(' ');

  const onKey = (event: KeyboardEvent) => {
    const to = { ArrowLeft: current - 1, ArrowDown: current - 1, ArrowRight: current + 1, ArrowUp: current + 1, PageUp: current + 10, PageDown: current - 10, Home: 0, End: last }[event.key];
    if (to === undefined) return;
    event.preventDefault();
    event.stopPropagation(); // na tela, as mesmas setas já passam os lances
    onSelect(Math.max(0, Math.min(last, to)));
  };

  return (
    <svg
      className="evalgraph"
      viewBox={`0 0 100 ${HEIGHT}`}
      preserveAspectRatio="none"
      role="slider"
      tabIndex={0}
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={last}
      aria-valuenow={current}
      aria-valuetext={describe(current)}
      onKeyDown={onKey}
      onClick={(event) => {
        const box = event.currentTarget.getBoundingClientRect();
        const ratio = (event.clientX - box.left) / box.width;
        onSelect(Math.max(0, Math.min(last, Math.round(ratio * last))));
      }}
    >
      <rect className="evalgraph__black" x="0" y="0" width="100" height={HEIGHT} />
      <polygon className="evalgraph__white" points={`0,${HEIGHT} ${line} 100,${HEIGHT}`} />
      <line className="evalgraph__middle" x1="0" x2="100" y1={HEIGHT / 2} y2={HEIGHT / 2} />
      {moves
        .filter((m) => m.class === 'blunder' || m.class === 'mistake' || m.class === 'miss' || m.class === 'brilliant')
        .map((m) => (
          <line
            key={m.ply}
            className={`evalgraph__mark evalgraph__mark--${m.class}`}
            x1={x(m.ply)}
            x2={x(m.ply)}
            y1={m.side === 'w' ? HEIGHT - 12 : 0}
            y2={m.side === 'w' ? HEIGHT : 12}
          />
        ))}
      <line className="evalgraph__cursor" x1={x(current)} x2={x(current)} y1="0" y2={HEIGHT} />
    </svg>
  );
}
