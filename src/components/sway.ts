// A peça arrastada pende da mão: quanto mais rápido o movimento para o lado, mais ela inclina, e balança até parar.

export interface Swing {
  /** inclinação em graus; positivo quando a mão vai para a direita e a base fica para trás */
  angle: number;
  /** graus por segundo */
  speed: number;
}

/** a inclinação para onde o movimento puxa nunca passa disto; o embalo pode passar um pouco */
const LEAN = 18;
/** graus de inclinação para cada casa por segundo */
const PULL = 1.6;
const STIFFNESS = 190;
const DAMPING = 11;
/** passo pequeno, para a mola não explodir quando a tela engasga */
const STEP = 1 / 240;

/** `squares`: quantas casas por segundo a mão anda para a direita. `seconds`: tempo desde o quadro anterior. */
export function swing({ angle, speed }: Swing, squares: number, seconds: number): Swing {
  const target = Math.max(-LEAN, Math.min(LEAN, squares * PULL));
  for (let left = Math.min(seconds, 0.1); left > 0; left -= STEP) {
    const dt = Math.min(left, STEP);
    speed += ((target - angle) * STIFFNESS - speed * DAMPING) * dt;
    angle += speed * dt;
  }
  return { angle, speed };
}
