import { useCallback, useEffect, useRef, useState } from 'react';

const LOCK = 'xadrez-partida';
/** Depois disso sem resposta, é porque outra aba está com a partida. */
const WAIT_MS = 250;

/**
 * Só uma aba conduz a partida: duas teriam dois relógios e dois resultados para o mesmo jogo.
 * "waiting" dura um instante, ao abrir; "other" quer dizer que a partida está em outra aba.
 * Quando a outra aba fecha ou sai da tela Jogar, esta assume sozinha.
 */
export function useGameOwner(): { owner: 'waiting' | 'me' | 'other'; takeOver: () => void } {
  const locks = typeof navigator === 'undefined' ? undefined : navigator.locks;
  // Navegador sem essa trava: cada aba cuida da sua partida, como antes.
  const [owner, setOwner] = useState<'waiting' | 'me' | 'other'>(locks ? 'waiting' : 'me');
  const ask = useRef<(steal: boolean) => void>(() => undefined);

  useEffect(() => {
    if (!locks) return;
    let alive = true;
    let release = () => {};
    let queued = new AbortController();
    const request = (steal: boolean) => {
      queued.abort();
      const mine = (queued = new AbortController());
      const hold = () => {
        if (!alive) return;
        setOwner('me');
        return new Promise<void>((resolve) => (release = resolve));
      };
      // `steal` e `signal` não podem ir juntos.
      locks.request(LOCK, steal ? { steal } : { signal: mine.signal }, hold).catch((error: unknown) => {
        // Outra aba assumiu: esta vira só espectadora e volta para a fila.
        if (!alive || (error as Error).name !== 'AbortError' || mine.signal.aborted) return;
        setOwner('other');
        request(false);
      });
    };
    ask.current = request;
    request(false);
    const timer = window.setTimeout(() => setOwner((now) => (now === 'waiting' ? 'other' : now)), WAIT_MS);
    return () => {
      alive = false;
      window.clearTimeout(timer);
      queued.abort();
      release();
    };
  }, [locks]);

  return { owner, takeOver: useCallback(() => ask.current(true), []) };
}
