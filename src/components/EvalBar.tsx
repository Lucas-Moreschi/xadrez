import type { Side } from '../chess/clock';
import { formatEval, winPercent } from '../analysis/score';

/** Barra vertical ao lado do tabuleiro: quanto mais branca, melhor para as brancas. */
export function EvalBar({ value, orientation }: { value: { cp: number; mate?: number } | null; orientation: Side }) {
  const white = value ? winPercent(value.cp) : 50;
  const whiteAhead = value ? value.cp >= 0 : true;
  return (
    <div className={`evalbar evalbar--${orientation}`} aria-hidden="true">
      <div className="evalbar__white" style={{ height: `${white}%` }} />
      {value && (
        <span className={`evalbar__label evalbar__label--${whiteAhead ? 'w' : 'b'}`}>
          {formatEval(value).replace(/^[+-]/, '')}
        </span>
      )}
    </div>
  );
}
