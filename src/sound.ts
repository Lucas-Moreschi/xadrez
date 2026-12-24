export type SoundKind = 'move' | 'capture' | 'check' | 'end';

let context: AudioContext | null = null;

function tone(frequency: number, start: number, duration: number, volume: number, type: OscillatorType = 'sine') {
  if (!context) return;
  const oscillator = context.createOscillator();
  const gain = context.createGain();
  oscillator.type = type;
  oscillator.frequency.value = frequency;
  const at = context.currentTime + start;
  gain.gain.setValueAtTime(volume, at);
  gain.gain.exponentialRampToValueAtTime(0.0001, at + duration);
  oscillator.connect(gain).connect(context.destination);
  oscillator.start(at);
  oscillator.stop(at + duration);
}

/** Sons curtos gerados na hora, sem arquivos de áudio. */
export function playSound(kind: SoundKind) {
  try {
    context ??= new AudioContext();
    if (context.state === 'suspended') void context.resume();
    if (kind === 'move') tone(220, 0, 0.09, 0.12, 'triangle');
    if (kind === 'capture') {
      tone(150, 0, 0.12, 0.16, 'triangle');
      tone(95, 0.02, 0.14, 0.1, 'square');
    }
    if (kind === 'check') {
      tone(220, 0, 0.09, 0.12, 'triangle');
      tone(660, 0.06, 0.16, 0.07);
    }
    if (kind === 'end') {
      tone(392, 0, 0.22, 0.09);
      tone(523, 0.16, 0.22, 0.09);
      tone(659, 0.32, 0.4, 0.09);
    }
  } catch {
    // Navegador sem áudio ou som bloqueado: o jogo segue em silêncio.
  }
}
