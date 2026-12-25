// O que o app pede ao aparelho: um toque de vibração e a tela acesa. Onde não existe (iPhone não vibra pelo navegador), nada acontece.

export function buzz(pattern: number | number[]): void {
  try {
    // antes do primeiro toque o navegador recusa e reclama no console
    if (navigator.userActivation?.hasBeenActive !== false) navigator.vibrate?.(pattern);
  } catch {
    // aparelho sem vibração
  }
}

/** Sem ninguém tocar por este tempo, a tela volta a apagar sozinha. */
const IDLE = 5 * 60_000;

/** Segura a tela acesa enquanto a pessoa pensa ou ouve a lição. Devolve a função que solta. */
export function keepAwake(): () => void {
  if (!('wakeLock' in navigator)) return () => undefined;
  let lock: WakeLockSentinel | null = null;
  let asking = false;
  let over = false;
  let timer = 0;
  const release = () => {
    void lock?.release().catch(() => undefined);
    lock = null;
  };
  const hold = async () => {
    if (asking || (lock && !lock.released) || document.visibilityState !== 'visible') return;
    asking = true;
    try {
      lock = await navigator.wakeLock.request('screen');
      if (over) release();
    } catch {
      // bateria fraca ou permissão negada: a tela apaga como sempre
    }
    asking = false;
  };
  const stir = () => {
    window.clearTimeout(timer);
    timer = window.setTimeout(release, IDLE);
    void hold();
  };
  const events = ['pointerdown', 'keydown'] as const;
  events.forEach((name) => window.addEventListener(name, stir));
  // o navegador solta a tela quando a pessoa troca de aba
  document.addEventListener('visibilitychange', stir);
  stir();
  return () => {
    over = true;
    window.clearTimeout(timer);
    events.forEach((name) => window.removeEventListener(name, stir));
    document.removeEventListener('visibilitychange', stir);
    release();
  };
}
