import { isCostly } from '../train/judge';
import type { PlayStep } from './types';

/** Final empatado oscila na conta do motor. Só abaixo disto, em chance de vitória, o empate está mesmo indo embora. */
const LOSING = 25;

/** O lance estragou o objetivo do passo? `before` e `after`: chance de vitória da pessoa, de 0 a 100. */
export const ruined = (goal: PlayStep['goal'], before: number, after: number): boolean => isCostly(before, after) && (goal !== 'draw' || after < LOSING);

/** De que lance recomeçar quando a partida acabou mal: desfaz o último lance da pessoa e a resposta, se houve. */
export const undoLast = (plies: number, myTurn: boolean): number => Math.max(0, plies - (myTurn ? 2 : 1));
