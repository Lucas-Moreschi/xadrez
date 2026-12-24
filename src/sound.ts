import type { MoveClass } from './analysis/review';

export type SoundKind = 'move' | 'capture' | 'check' | 'end' | 'right' | 'wrong';

let context: AudioContext | null = null;
let noise: AudioBuffer | null = null;

/** Liga o áudio (o navegador só deixa depois do primeiro toque da pessoa) e devolve a hora de agora. */
function ready(): number | null {
  try {
    context ??= new AudioContext();
    if (context.state === 'suspended') void context.resume();
    return context.currentTime;
  } catch {
    return null; // navegador sem áudio: o app segue em silêncio
  }
}

function envelope(at: number, duration: number, volume: number): GainNode {
  const gain = context!.createGain();
  gain.gain.setValueAtTime(volume, at);
  gain.gain.exponentialRampToValueAtTime(0.0001, at + duration);
  gain.connect(context!.destination);
  return gain;
}

/** Nota que decai, com o tom escorregando até `to` se for dado. */
function tone(at: number, frequency: number, duration: number, volume: number, type: OscillatorType = 'sine', to?: number) {
  const oscillator = context!.createOscillator();
  oscillator.type = type;
  oscillator.frequency.setValueAtTime(frequency, at);
  if (to) oscillator.frequency.exponentialRampToValueAtTime(to, at + duration);
  oscillator.connect(envelope(at, duration, volume));
  oscillator.start(at);
  oscillator.stop(at + duration);
}

/** Madeira batendo em madeira: um estalo curto (o contato) e um baque grave (o tabuleiro). */
function knock(at: number, volume: number, pitch = 1) {
  if (!noise) {
    noise = context!.createBuffer(1, Math.floor(context!.sampleRate * 0.05), context!.sampleRate);
    const samples = noise.getChannelData(0);
    for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
  }
  const source = context!.createBufferSource();
  source.buffer = noise;
  const filter = context!.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.value = 1500 * pitch;
  filter.Q.value = 1.4;
  source.connect(filter).connect(envelope(at, 0.045, volume * 1.5));
  source.start(at);
  tone(at, 310 * pitch, 0.09, volume, 'sine', 130 * pitch);
}

/** Sino: a nota e um harmônico mais agudo, que some antes. */
function bell(at: number, frequency: number, duration: number, volume: number) {
  tone(at, frequency, duration, volume);
  tone(at, frequency * 2.76, duration * 0.4, volume * 0.3);
}

/** Sons curtos gerados na hora, sem arquivos de áudio. */
export function playSound(kind: SoundKind) {
  const at = ready();
  if (at === null) return;
  if (kind === 'move') knock(at, 0.3);
  if (kind === 'capture') {
    knock(at, 0.36, 1.35);
    knock(at + 0.055, 0.34, 0.8);
  }
  if (kind === 'check') {
    knock(at, 0.3);
    bell(at + 0.05, 740, 0.28, 0.08);
  }
  if (kind === 'end') [392, 523, 659].forEach((note, i) => bell(at + i * 0.15, note, 0.5, 0.09));
  if (kind === 'right') [587, 880].forEach((note, i) => bell(at + 0.08 + i * 0.09, note, 0.35, 0.07));
  if (kind === 'wrong') [196, 156].forEach((note, i) => tone(at + 0.06 + i * 0.11, note, 0.18, 0.12, 'triangle'));
}

/** O som de um lance, pela notação: captura, xeque ou lance comum. Roque são duas peças pousando. */
export function playMove(san: string) {
  playSound(/[+#]/.test(san) ? 'check' : san.includes('x') ? 'capture' : 'move');
  if (san.startsWith('O-O') && context) knock(context.currentTime + 0.12, 0.28, 0.9);
}

/** Na revisão, os lances que decidem a partida têm um som por cima do da peça. Os comuns ficam só com a madeira. */
export function playClass(kind: MoveClass) {
  const at = ready();
  if (at === null) return;
  if (kind === 'brilliant') {
    [659, 831, 988, 1319, 1661].forEach((note, i) => bell(at + 0.1 + i * 0.065, note, 0.9 - i * 0.08, 0.1));
    [2637, 3322, 3951].forEach((note, i) => tone(at + 0.46 + i * 0.07, note, 0.4, 0.022));
    tone(at + 0.1, 165, 0.8, 0.12, 'triangle');
  }
  if (kind === 'great') [784, 1175].forEach((note, i) => bell(at + 0.1 + i * 0.1, note, 0.5, 0.09));
  if (kind === 'miss') tone(at + 0.09, 294, 0.3, 0.1, 'triangle', 247);
  if (kind === 'mistake') tone(at + 0.09, 208, 0.24, 0.11, 'triangle', 175);
  if (kind === 'blunder') {
    tone(at + 0.09, 208, 0.2, 0.14, 'triangle', 185);
    tone(at + 0.28, 147, 0.42, 0.16, 'triangle', 98);
  }
}
