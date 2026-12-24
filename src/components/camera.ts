import type { Side } from '../chess/clock';
import { calm, EASE, slideIn } from './motion';

// A câmera que desce: a mesa em perspectiva e o tabuleiro de jogo são elementos diferentes, em telas diferentes.
// Quando a mesa sai, fica uma cópia dela, que viaja até o tabuleiro que entra e some. Se a posição é outra (ou o tabuleiro
// começa vazio), as peças saem no caminho, para nenhuma sumir de repente na chegada.

const DURATION = 480;

interface Scene {
  node: HTMLElement;
  rect: DOMRect;
  key: string;
  at: number;
}
let left: Scene | null = null;

export const sceneKey = (fen: string, orientation: Side) => `${fen.split(' ')[0]} ${orientation}`;

export function leaveTable(table: HTMLElement, key: string): void {
  const node = table.cloneNode(true) as HTMLElement;
  left = { node, rect: table.getBoundingClientRect(), key, at: performance.now() };
}

/** Chamado pelo tabuleiro de jogo ao nascer. Ele já está pronto e aceita lances: a cópia só passa por cima, sem pegar cliques. */
export function descend(board: HTMLElement, key: string): void {
  const scene = left;
  left = null;
  if (!scene || performance.now() - scene.at > 400 || scene.rect.width === 0 || calm()) return;
  const target = board.querySelector('.board__ground')!.getBoundingClientRect();
  const { node, rect } = scene;
  node.classList.add('mesa--desce');
  node.classList.toggle('mesa--limpa', scene.key !== key);
  Object.assign(node.style, { left: `${rect.left}px`, top: `${rect.top}px`, width: `${rect.width}px`, height: `${rect.height}px` });
  document.body.append(node);
  board.dataset.espera = '';

  const trip = node.animate(
    [{ transform: 'none' }, { transform: `translate(${target.left - rect.left}px, ${target.top - rect.top}px) scale(${target.width / rect.width})` }],
    { duration: DURATION, easing: EASE, fill: 'forwards' },
  );
  // Quem já quer jogar não espera a câmera.
  const hurry = () => trip.finish();
  trip.onfinish = () => {
    node.remove();
    delete board.dataset.espera;
    window.removeEventListener('pointerdown', hurry, true);
    window.removeEventListener('keydown', hurry, true);
  };
  window.addEventListener('pointerdown', hurry, true);
  window.addEventListener('keydown', hurry, true);

  const play = board.closest('.play');
  if (play) slideIn(play);
}
