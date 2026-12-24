import { Piece } from './Piece';

/** Passos de uma sequência como casas de tabuleiro: as já feitas marcadas, o peão na atual. */
export function PathStrip({ index, total, label }: { index: number; total: number; label: string }) {
  return (
    <div className="path" role="img" aria-label={label}>
      {Array.from({ length: total }, (_, i) => {
        const tone = `map__square${i % 2 ? '' : ' map__square--dark'}`;
        return i === index ? (
          <Piece key={i} name="pawn" className={`${tone} map__square--here`} />
        ) : (
          <span key={i} className={tone}>
            {i < index && (
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d="M4 13l5 5L20 6" fill="none" stroke="currentColor" strokeWidth="3.5" />
              </svg>
            )}
          </span>
        );
      })}
    </div>
  );
}
