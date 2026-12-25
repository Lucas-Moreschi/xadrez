import { createContext, useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react';
import { mouthAt } from '../learn/mouth';
import { narrator } from '../learn/player';
import '../styles/mestre.css';

/** Onde a barra do tabuleiro escreve a resposta (dentro do balão) e o movimento da boca, se a voz está tocando. Null: a tela não tem treinador. */
export const CoachContext = createContext<{ slot: HTMLElement | null; mouth: string | null } | null>(null);

/** O mestre da praça: boina, bigode e colete. A boca segue a força da voz e para nas pausas; a cara muda com o resultado (mestre.css). */
export function CoachFace({ mouth }: { mouth: string | null }) {
  const face = useRef<SVGSVGElement>(null);
  useEffect(() => {
    const svg = face.current;
    if (!mouth || !svg || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    let request = 0;
    const follow = () => {
      // um tico adiantado, porque a boca leva esse tempo para chegar lá
      const open = String(mouthAt(mouth, narrator().currentTime + 0.05));
      if (svg.dataset.boca !== open) svg.dataset.boca = open;
      request = requestAnimationFrame(follow);
    };
    follow();
    return () => {
      cancelAnimationFrame(request);
      delete svg.dataset.boca;
    };
  }, [mouth]);
  return (
    <svg ref={face} className="mestre" viewBox="0 0 96 100" aria-hidden="true">
      <path d="M6 100c0-17 14-26 42-26s42 9 42 26z" fill="#1f6b50" />
      <path d="M33 75l15 25 15-25-15-4z" fill="#f3ecdb" />
      <path d="M33 74l-7 5 14 21h8zM63 74l7 5-14 21h-8z" fill="#174f3c" />
      <path d="M40 80l8 4 8-4v9l-8-4-8 4z" fill="#a92a1e" />
      <path d="M39 60h18v14c0 5-4 9-9 9s-9-4-9-9z" fill="#a8683f" />
      <ellipse cx="26" cy="46" rx="4.500" ry="6.500" fill="#b8764a" />
      <ellipse cx="70" cy="46" rx="4.500" ry="6.500" fill="#b8764a" />
      <path d="M27 40c0-15 8-22 21-22s21 7 21 22v8c0 14-9 24-21 24s-21-10-21-24z" fill="#c78555" />
      <path d="M26 32h7c-1 5-2 9-3 14l-4-2c-2-4-2-8 0-12zM70 32h-7c1 5 2 9 3 14l4-2c2-4 2-8 0-12z" fill="#e4e0d5" />
      <path d="M23 33C19 17 32 7 50 7c17 0 28 9 24 25-16-6-36-6-51 1z" fill="#6b4326" />
      <path d="M22 34c14-9 38-10 53-2 3 2 2 5-1 5-16-4-34-4-49 1-4 1-6-2-3-4z" fill="#4a2c17" />
      <circle cx="50" cy="7.500" r="2.500" fill="#4a2c17" />
      <g className="mestre__sobrancelhas" fill="none" stroke="#e4e0d5" strokeWidth="3" strokeLinecap="round">
        <path className="mestre__sobrancelha" d="M35 43q4-3 8-1" />
        <path d="M53 42q4-2 8 1" />
      </g>
      <g className="mestre__olhos" fill="#2a1810">
        <ellipse cx="39.500" cy="49" rx="2.300" ry="2.900" />
        <ellipse cx="56.500" cy="49" rx="2.300" ry="2.900" />
      </g>
      <g className="mestre__sorriso" fill="none" stroke="#2a1810" strokeWidth="2.400" strokeLinecap="round">
        <path d="M36.500 50q3-4 6 0M53.500 50q3-4 6 0" />
      </g>
      <path d="M48 48c-1 4-4 6-3 8 1 1.500 5 1.500 6 0 1-2-2-4-3-8z" fill="#b06e43" />
      <ellipse className="mestre__boca" cx="48" cy="64" rx="5.500" ry="3" fill="#5a2018" />
      <path d="M48 58c-5-4-13-1-16 6 6 1 12 0 16-3 4 3 10 4 16 3-3-7-11-10-16-6z" fill="#f1ede2" />
    </svg>
  );
}

/** No celular a fala longa não cabe inteira no balão: ele rola sozinho junto com a voz, até a pessoa mexer nele. Fala nova começa do alto. */
export function useFollow(box: RefObject<HTMLElement | null>, mouth: string | null, said?: unknown) {
  useEffect(() => {
    box.current?.scrollTo(0, 0); // sem devolver nada: no Chrome novo isto devolve uma promessa, e o React a tomaria pela limpeza do efeito
  }, [box, said]);
  useEffect(() => {
    const element = box.current;
    if (!mouth || !element) return;
    const audio = narrator();
    const follow = () => {
      if (element.scrollHeight - element.clientHeight < 4 || !audio.duration) return;
      element.scrollTo({ top: (audio.currentTime / audio.duration) * element.scrollHeight - element.clientHeight / 2, behavior: 'smooth' });
    };
    const timer = window.setInterval(follow, 400);
    const stop = () => window.clearInterval(timer);
    element.addEventListener('pointerdown', stop);
    element.addEventListener('wheel', stop, { passive: true });
    return () => {
      stop();
      element.removeEventListener('pointerdown', stop);
      element.removeEventListener('wheel', stop);
    };
  }, [box, mouth]);
}

/** O treinador e o balão com o que ele diz agora. A resposta de cada lance chega pela barra do tabuleiro. */
export function Coach({ setSlot, mouth = null, bar = false, children }: { setSlot?: (slot: HTMLElement | null) => void; mouth?: string | null; /** no celular a barra fala por ele */ bar?: boolean; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  useFollow(box, mouth);
  return (
    <div className={`fala${bar ? ' fala--barra' : ''}`}>
      <CoachFace mouth={mouth} />
      <div ref={box} className="fala__balao">
        {children}
        {setSlot && <div ref={setSlot} className="fala__vaga" />}
      </div>
    </div>
  );
}

/** Liga a barra do tabuleiro ao balão do painel. */
export function useCoach(mouth: string | null = null) {
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  return { setSlot, value: useMemo(() => ({ slot, mouth }), [slot, mouth]) };
}
