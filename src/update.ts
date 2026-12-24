import { useSyncExternalStore } from 'react';
import heavy from 'virtual:heavy';
import { registerSW } from 'virtual:pwa-register';

// Versão nova do app. Ela é baixada sozinha e fica esperando: trocar recarrega a página, então quem decide é a pessoa.
// Só ao abrir o app, antes de qualquer toque, a troca é automática: ainda não há nada para perder.

const OPENING = 10_000;
const HOUR = 60 * 60 * 1000;

let ready = false;
let touched = false;
let registration: ServiceWorkerRegistration | undefined;
const listeners = new Set<() => void>();
const set = (value: boolean) => {
  ready = value;
  for (const listener of listeners) listener();
};

/** Passa para a versão nova e recarrega. */
export function applyUpdate(): void {
  // Outra aba já trocou: basta recarregar esta.
  if (!registration?.waiting) return window.location.reload();
  navigator.serviceWorker.addEventListener('controllerchange', () => window.location.reload(), { once: true });
  void activate();
}

let activate: (reload?: boolean) => Promise<void> = async () => undefined;

/** Instala o service worker, que deixa o app abrir e jogar sem internet, e procura versão nova. */
export function startUpdates(): void {
  for (const type of ['pointerdown', 'keydown'] as const) window.addEventListener(type, () => (touched = true), { once: true, capture: true });
  if (import.meta.env.PROD) window.setTimeout(() => void keepHeavyParts().catch(() => undefined), OPENING);
  activate = registerSW({
    immediate: true,
    onRegisteredSW: (_url, found) => {
      registration = found;
      let last = Date.now();
      // App aberto por dias, no celular: procura de novo quando a pessoa volta a ele.
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState !== 'visible' || Date.now() - last < HOUR) return;
        last = Date.now();
        void found?.update().catch(() => undefined);
      });
    },
    onNeedRefresh: () => {
      if (!touched && performance.now() < OPENING) {
        void navigator.serviceWorker.getRegistration().then((found) => {
          registration ??= found;
          if (registration?.waiting && !touched) applyUpdate();
          else set(true);
        });
      } else set(true);
    },
    // Quem recarrega é applyUpdate. Sem isto, aceitar numa aba recarregaria as outras no meio do que estivessem fazendo.
    onNeedReload: () => undefined,
  });
}

/** Rede do aparelho; só alguns navegadores contam. */
type Network = { saveData?: boolean; type?: string };

/**
 * Guarda o motor, os problemas e as aberturas dos bots, para o app inteiro funcionar sem internet.
 * Espera a tela sossegar. Nos dados móveis, só para quem instalou o app: nos outros, cada parte é guardada quando for usada.
 */
export async function keepHeavyParts(): Promise<void> {
  const network = (navigator as { connection?: Network }).connection;
  const installed = window.matchMedia('(display-mode: standalone)').matches;
  if (!('serviceWorker' in navigator) || network?.saveData || (network?.type === 'cellular' && !installed)) return;
  await navigator.serviceWorker.ready;
  // Só passando pelo service worker o arquivo fica guardado.
  if (!navigator.serviceWorker.controller) await new Promise((resolve) => navigator.serviceWorker.addEventListener('controllerchange', resolve, { once: true }));
  for (const file of heavy) {
    const url = new URL(file, document.baseURI).href;
    if (!(await caches.match(url))) await fetch(url, { priority: 'low' }).then((answer) => answer.blob());
  }
}

export const useUpdateReady = (): [boolean, () => void] => [
  useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => ready,
  ),
  () => set(false),
];
