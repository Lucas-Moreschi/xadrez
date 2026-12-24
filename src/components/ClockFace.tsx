import { useEffect, useState } from 'react';
import { Dial } from './Dial';
import { formatClock, timeLeft, type ClockState, type Side } from '../chess/clock';

interface Props {
  clock: ClockState;
  side: Side;
}

/** Mostrador do relógio de um lado. Só o lado com o relógio correndo se redesenha a cada décimo de segundo. */
export function ClockFace({ clock, side }: Props) {
  const running = clock.active === side;
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!running) return;
    setNow(Date.now());
    const id = window.setInterval(() => setNow(Date.now()), 100);
    return () => window.clearInterval(id);
  }, [running]);

  const left = timeLeft(clock, side, now);
  const state = running ? (left < 20_000 ? 'low' : 'running') : 'idle';

  return (
    <span className={`clock clock--${state}`} role="timer" aria-live="off">
      <Dial minutes={left / 60_000} size={36} countdown />
      {/* cada caractere numa caixa de largura fixa, para os dígitos não dançarem */}
      {[...formatClock(left)].map((char, index) => (
        <span key={index} className={/\d/.test(char) ? 'clock__digit' : 'clock__sep'}>
          {char}
        </span>
      ))}
    </span>
  );
}
