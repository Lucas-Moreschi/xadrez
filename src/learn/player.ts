/** Um tocador só para o app inteiro: o iPhone libera o som por elemento, e só quando ele toca durante um toque da pessoa. */
let player: HTMLAudioElement | undefined;
export const narrator = (): HTMLAudioElement => (player ??= new Audio());

/** Toca um instante de silêncio: feito durante um toque, libera o tocador para começar sozinho depois. */
export function wake(): Promise<void> {
  const audio = narrator();
  audio.src = `${import.meta.env.BASE_URL}voz/silencio.mp3`;
  return audio.play();
}

/** Os gestos que o navegador aceita como permissão para tocar som. */
export const GESTURES = ['click', 'touchend', 'keydown'] as const;

/**
 * A caminho de uma lição, toca um instante de silêncio no próprio toque: assim a voz pode começar sozinha logo depois.
 * Só nesse caminho, porque tocar qualquer coisa interrompe a música que a pessoa estiver ouvindo em outro app.
 */
export function openTheWay(): () => void {
  const stop = () => GESTURES.forEach((name) => window.removeEventListener(name, tap, true));
  const tap = (event: Event) => {
    const link = event.target instanceof Element ? event.target.closest('a')?.getAttribute('href') : null;
    if (!window.location.hash.startsWith('#/aprender') && !link?.includes('/aprender')) return;
    if (!narrator().paused) return stop();
    wake().then(stop, () => {}); // rolar a tela também termina em touchend, mas não vale como toque: tenta no próximo
  };
  GESTURES.forEach((name) => window.addEventListener(name, tap, true));
  return stop;
}
