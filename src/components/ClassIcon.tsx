import { CLASS_GLYPH, type MoveClass } from '../analysis/review';

/** Classes sem sinal de anotação ganham desenho: estrela, joinha, visto, xis e livro. São os mesmos sinais do Chess.com. */
const ART: Partial<Record<MoveClass, string>> = {
  best: '<path d="M0-11l3.2 7 7.6.8-5.7 5.1 1.7 7.5L0 5.5l-6.8 3.9 1.7-7.5-5.7-5.1 7.6-.8z" fill="#fff"/>',
  excellent: '<path d="M-9-1h4v10h-4zM-3 9V-1l4-9c2.6 0 3.4 2 2.8 4L3-2h6c1.6 0 2.2 1.4 1.8 2.8L9 7.4C8.7 8.5 8 9 7 9z" fill="#fff"/>',
  good: '<path d="M-8 0l5.5 6L8-6" fill="none" stroke="#fff" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round"/>',
  miss: '<path d="M-7-7L7 7M7-7L-7 7" fill="none" stroke="#fff" stroke-width="5" stroke-linecap="round"/>',
  book: '<path d="M-10-7c4-1.5 7-1 9 1V8c-2-2-5-2.5-9-1zM10-7c-4-1.5-7-1-9 1V8c2-2 5-2.5 9-1z" fill="#fff"/>',
};

/** O sinal da classe, centrado em 0,0 num círculo de raio 19. Serve ao tabuleiro (SVG do chessground) e ao ícone. */
export const classArt = (kind: MoveClass): string =>
  `<circle r="19" style="fill:var(--c-${kind})" stroke="#fff" stroke-width="3"/>${
    ART[kind] ?? `<text y="8.5" text-anchor="middle" fill="#fff" font-size="25" font-weight="800" letter-spacing="-1">${CLASS_GLYPH[kind] ?? ''}</text>`
  }`;

/** O mesmo símbolo que aparece em cima da peça, para usar no meio do texto. O nome da classe vai escrito ao lado. */
export function ClassIcon({ kind }: { kind: MoveClass }) {
  return <svg className="simbolo" viewBox="-21 -21 42 42" aria-hidden="true" dangerouslySetInnerHTML={{ __html: classArt(kind) }} />;
}
