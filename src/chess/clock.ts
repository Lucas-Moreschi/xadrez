export type Side = 'w' | 'b';

export type TimeCategory = 'none' | 'bullet' | 'blitz' | 'rapid' | 'classical';

export interface TimeControl {
  id: string;
  /** minutos iniciais (0 = sem relógio) */
  minutes: number;
  /** segundos somados a cada lance */
  increment: number;
}

export const TIME_CONTROLS: TimeControl[] = [
  { id: 'none', minutes: 0, increment: 0 },
  { id: '1+0', minutes: 1, increment: 0 },
  { id: '2+1', minutes: 2, increment: 1 },
  { id: '3+0', minutes: 3, increment: 0 },
  { id: '3+2', minutes: 3, increment: 2 },
  { id: '5+0', minutes: 5, increment: 0 },
  { id: '5+3', minutes: 5, increment: 3 },
  { id: '10+0', minutes: 10, increment: 0 },
  { id: '15+10', minutes: 15, increment: 10 },
  { id: '30+0', minutes: 30, increment: 0 },
  { id: '60+30', minutes: 60, increment: 30 },
];

export function findTimeControl(id: string): TimeControl {
  return TIME_CONTROLS.find((tc) => tc.id === id) ?? TIME_CONTROLS[0];
}

/** Mesma conta que os sites usam: tempo base + 40 lances de incremento. */
export function categoryOf(tc: TimeControl): TimeCategory {
  if (tc.minutes === 0) return 'none';
  const estimated = tc.minutes * 60 + tc.increment * 40;
  if (estimated < 180) return 'bullet';
  if (estimated < 600) return 'blitz';
  if (estimated < 3600) return 'rapid';
  return 'classical';
}

export function timeControlLabel(tc: TimeControl): string {
  return tc.increment ? `${tc.minutes} | ${tc.increment}` : `${tc.minutes} min`;
}

export interface ClockState {
  /** milissegundos restantes de cada lado, medidos no início do lance atual */
  remaining: Record<Side, number>;
  /** milissegundos somados a cada lance */
  increment: number;
  /** lado com o relógio correndo, ou null se parado */
  active: Side | null;
  /** instante em que o relógio do lado ativo começou a correr */
  since: number | null;
}

export function createClock(tc: TimeControl, now: number): ClockState | null {
  if (tc.minutes === 0) return null;
  const base = tc.minutes * 60_000;
  return { remaining: { w: base, b: base }, increment: tc.increment * 1000, active: 'w', since: now };
}

export function timeLeft(clock: ClockState, side: Side, now: number): number {
  if (clock.active !== side || clock.since === null) return clock.remaining[side];
  // `now` pode vir de um relógio de tela um pouco atrasado; tempo gasto nunca é negativo.
  const elapsed = Math.max(0, now - clock.since);
  return Math.max(0, clock.remaining[side] - elapsed);
}

/** O lado ativo acabou de jogar: desconta o tempo gasto, soma o incremento e passa a vez. */
export function press(clock: ClockState, now: number): ClockState {
  const mover = clock.active;
  if (mover === null) return clock;
  const other: Side = mover === 'w' ? 'b' : 'w';
  return {
    ...clock,
    remaining: { ...clock.remaining, [mover]: timeLeft(clock, mover, now) + clock.increment },
    active: other,
    since: now,
  };
}

/** Para o relógio, guardando o tempo já gasto pelo lado ativo. */
export function stopClock(clock: ClockState, now: number): ClockState {
  if (clock.active === null) return clock;
  return {
    ...clock,
    remaining: { ...clock.remaining, [clock.active]: timeLeft(clock, clock.active, now) },
    active: null,
    since: null,
  };
}

/** Faz o relógio do lado ativo voltar a correr a partir de agora (usado ao reabrir o app). */
export function resumeClock(clock: ClockState, now: number): ClockState {
  return clock.active === null ? clock : { ...clock, since: now };
}

export function formatClock(ms: number): string {
  const clamped = Math.max(0, ms);
  if (clamped < 20_000) {
    const tenths = Math.floor(clamped / 100);
    return `0:${String(Math.floor(tenths / 10)).padStart(2, '0')}.${tenths % 10}`;
  }
  const total = Math.ceil(clamped / 1000);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const ss = String(s).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}
