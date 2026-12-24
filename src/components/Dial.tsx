/** Mostrador de ponteiro, como o do relógio de xadrez. `countdown`: o ponteiro sobe até o 12 quando o tempo acaba. */
export function Dial({ minutes, size = 96, countdown = false }: { minutes: number; size?: number; countdown?: boolean }) {
  const shown = Math.max(0, Math.min(59.9, minutes));
  const angle = ((countdown ? -shown : shown) / 60) * 2 * Math.PI;
  const at = (radius: number, a: number) => `${(50 + radius * Math.sin(a)).toFixed(2)} ${(50 - radius * Math.cos(a)).toFixed(2)}`;
  const ticks = Array.from({ length: 12 }, (_, i) => {
    const a = (i / 12) * 2 * Math.PI;
    return `M${at(i % 3 ? 39 : 35, a)}L${at(43, a)}`;
  }).join('');
  return (
    <svg className="dial" viewBox="0 0 100 100" width={size} height={size} aria-hidden="true">
      <circle cx="50" cy="50" r="48" fill="#e9b44c" />
      <circle cx="50" cy="50" r="43" fill="#f5f6ee" />
      {shown > 0 && <path d={`M50 50V9A41 41 0 ${shown > 30 ? 1 : 0} ${countdown ? 0 : 1} ${at(41, angle)}z`} fill="#e9b44c" opacity=".5" />}
      <path d={ticks} stroke="#241812" strokeWidth={size < 50 ? 4 : 2} />
      <path d={`M50 50L${at(35, angle)}`} stroke="#241812" strokeWidth={size < 50 ? 8 : 4} strokeLinecap="round" />
    </svg>
  );
}
