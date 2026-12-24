import { useState } from 'react';

/** Dificuldade escolhida para problemas e cálculo: desloca o rating dos exercícios em relação ao da pessoa. */
export type Challenge = 'easier' | 'normal' | 'harder';
export const CHALLENGES: Challenge[] = ['easier', 'normal', 'harder'];
export const SHIFT: Record<Challenge, number> = { easier: -200, normal: 0, harder: 200 };

const KEY = 'xadrez.dificuldade';

const read = (): Challenge => {
  try {
    return CHALLENGES.find((item) => item === localStorage.getItem(KEY)) ?? 'normal';
  } catch {
    return 'normal';
  }
};

export function useChallenge(): [Challenge, (value: Challenge) => void] {
  const [challenge, setChallenge] = useState(read);
  return [
    challenge,
    (value) => {
      setChallenge(value);
      try {
        localStorage.setItem(KEY, value);
      } catch {
        // sem armazenamento: vale até sair da tela
      }
    },
  ];
}
