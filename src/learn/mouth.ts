/** Medidas por segundo da abertura da boca (ver `m` em content/voz). */
const RATE = 12;
const DIGITS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

/** Quanto a boca abre no instante `at` (segundos): de 0, fechada, a 3. Cada letra da gravação guarda três medidas seguidas. */
export function mouthAt(track: string, at: number): number {
  const frame = Math.floor(at * RATE);
  const three = DIGITS.indexOf(track[Math.floor(frame / 3)] ?? 'A');
  return (three >> (2 * (2 - (frame % 3)))) & 3;
}
