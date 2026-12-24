import { useEffect, useState } from 'react';
import { getData, onDataChange, updateData } from '../storage/data';
import type { GoalRhythm, Rhythm } from '../storage/profile';
import { expectedScore } from '../train/rating';

/**
 * Âncora humana (passo 5 da calibração): os ratings dos bots saem de estatísticas de partidas humanas,
 * e são corrigidos pelas partidas reais de quem tem rating conhecido no Chess.com.
 * Se a pessoa pontua mais do que o rating dela prevê, os bots estão valendo menos do que mostram, e o ajuste desce.
 *
 * Cada ritmo tem o próprio ajuste, porque no Chess.com cada ritmo tem o próprio rating: o de rápidas só aprende com
 * partidas de rápidas contra o rating de rápidas da pessoa. Os bots foram medidos no blitz, então é o blitz que
 * aparece nos outros ritmos até haver partidas suficientes. Não existe conversão fixa entre ritmos aqui.
 */
export interface Calibration {
  /** pontos somados ao rating nominal de todos os bots */
  offset: number;
  /** em quantas partidas o ajuste se apoia */
  n: number;
}

/** O Chess.com não dá rating separado para partidas clássicas: esse ritmo não tem como ser medido. */
export type AnchorRhythm = GoalRhythm;
export type Calibrations = Record<AnchorRhythm, Calibration>;

const RHYTHMS: AnchorRhythm[] = ['bullet', 'blitz', 'rapid'];
const EMPTY: Calibration = { offset: 0, n: 0 };
export const NO_CALIBRATION: Calibrations = { bullet: EMPTY, blitz: EMPTY, rapid: EMPTY };
const LIMIT = 300;
/** partidas no ritmo antes de ele ganhar um número próprio */
export const MIN_ANCHORS = 10;

/** O blitz fica na chave original, de quando só ele era calibrado. */
const keyOf = (rhythm: AnchorRhythm) => (rhythm === 'blitz' ? 'calibration' : `calibration:${rhythm}`);

export async function loadCalibrations(): Promise<Calibrations> {
  const [bullet, blitz, rapid] = await Promise.all(RHYTHMS.map((rhythm) => getData<Calibration>('bot', keyOf(rhythm))));
  return { bullet: bullet ?? EMPTY, blitz: blitz ?? EMPTY, rapid: rapid ?? EMPTY };
}

export function useCalibrations(): Calibrations {
  const [value, setValue] = useState(NO_CALIBRATION);
  useEffect(() => {
    let alive = true;
    const load = () => void loadCalibrations().then((next) => alive && setValue(next));
    load();
    const stop = onDataChange((ns) => ns === 'bot' && load());
    return () => {
      alive = false;
      stop();
    };
  }, []);
  return value;
}

/** O ritmo tem número próprio, tirado de partidas reais nele? Senão, o que aparece é o do blitz. */
export const isMeasured = (all: Calibrations, rhythm: Rhythm): boolean => rhythm !== 'classical' && rhythm !== 'blitz' && all[rhythm].n >= MIN_ANCHORS;

export const calibrationFor = (all: Calibrations, rhythm: Rhythm): Calibration => (isMeasured(all, rhythm) ? all[rhythm as AnchorRhythm] : all.blitz);

/** O ajuste depois de mais uma partida: `score` é o do humano (1, 0.5 ou 0). */
export function nextCalibration(current: Calibration, humanRating: number, botNominal: number, score: number): Calibration {
  const expected = expectedScore(humanRating, botNominal + current.offset);
  // Passos grandes no começo, pequenos depois: cada partida diz pouco sozinha.
  const step = Math.max(4, 24 / Math.sqrt(1 + current.n / 4));
  const offset = Math.max(-LIMIT, Math.min(LIMIT, current.offset - step * (score - expected)));
  return { offset: Math.round(offset * 10) / 10, n: current.n + 1 };
}

/** Corrige o ajuste do ritmo com o resultado de uma partida. Um ritmo novo parte do ajuste que o blitz já tem. */
export async function recordAnchor(rhythm: AnchorRhythm, humanRating: number, botNominal: number, score: number): Promise<Calibration> {
  const initial = rhythm === 'blitz' ? EMPTY : { offset: (await loadCalibrations()).blitz.offset, n: 0 };
  return updateData<Calibration>('bot', keyOf(rhythm), initial, (current) => nextCalibration(current, humanRating, botNominal, score));
}

/** Rating mostrado de um bot: o nominal mais o ajuste do ritmo, arredondado. */
export const shownRating = (nominal: number, calibration: Calibration): number => Math.round((nominal + calibration.offset) / 10) * 10;
