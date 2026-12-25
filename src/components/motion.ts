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

let spot: { rect: DOMRect; at: number } | null = null;

/** No celular a pergunta com respostas embaixo pede o tabuleiro em outro lugar: em vez de pular, ele desliza de onde estava no passo anterior. */
export function glide(board: HTMLElement): () => void {
  const from = spot;
  const to = board.getBoundingClientRect();
  if (from && performance.now() - from.at < 400 && from.rect.width > 0 && to.width > 0 && !calm()) {
    const [x, y, scale] = [from.rect.left - to.left, from.rect.top - to.top, from.rect.width / to.width];
    if (Math.abs(x) + Math.abs(y) > 2) {
      board.animate([{ transform: `translate(${x}px, ${y}px) scale(${scale})`, transformOrigin: '0 0' }, { transform: 'none', transformOrigin: '0 0' }], { duration: 260, easing: EASE });
    }
  }
  return () => {
    spot = { rect: board.getBoundingClientRect(), at: performance.now() };
  };
}
