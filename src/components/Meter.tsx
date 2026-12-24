/** Barrinha horizontal de 0 a 100. */
export function Meter({ value, label }: { value: number; label: string }) {
  return (
    <span className="gauge" role="img" aria-label={label}>
      <span style={{ width: `${Math.max(0, Math.min(100, value))}%` }} />
    </span>
  );
}
