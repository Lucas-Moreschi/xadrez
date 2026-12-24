// Movimentos feitos por código. Os que só dependem de um elemento aparecer ficam no CSS (sala.css).
// Todos usam só transform e opacidade, e nenhum segura a tela: tocar no tabuleiro encerra o que estiver no meio.

export const EASE = 'cubic-bezier(0.22, 1, 0.36, 1)';

export const calm = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** O painel e a barra do lance chegam da direita; o tabuleiro não sai do lugar. */
export function slideIn(play: Element): void {
  if (calm()) return;
  play.querySelectorAll(':scope > .panel, .movebar').forEach((part, i) => {
    part.animate([{ opacity: 0, transform: 'translateX(28px)' }, { opacity: 1, transform: 'none' }], { duration: 280, delay: 30 + i * 40, easing: EASE, fill: 'backwards' });
  });
}

/** Troca de tela. As folhas se animam sozinhas ao nascer; a mesa de jogo não pode, porque renasce a cada passo da lição. */
export function arrive(main: Element): void {
  const play = main.querySelector(':scope > .play');
  // com a câmera descendo (camera.ts), a chegada já está em andamento
  if (!play || calm() || play.querySelector('[data-espera]')) return;
  play.querySelector('.play__stage')?.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 200, easing: 'ease-out' });
  slideIn(play);
}
