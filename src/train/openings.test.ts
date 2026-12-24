import { describe, expect, it } from 'vitest';
import type { SavedGame } from '../storage/games';
import { asGood, compareGames, nextLine } from './openings';
import { REPERTOIRES } from './repertoires';

const DAY = 86_400_000;

describe('revisão das linhas', () => {
  it('repetir no mesmo dia não empurra a revisão', () => {
    const first = nextLine(undefined, true, 0);
    expect(first).toMatchObject({ stage: 0, runs: 1 });
    expect(nextLine(first, true, 60_000)).toEqual({ ...first, runs: 2 });
  });
  it('acertar logo depois de errar vale só um dia', () => {
    const missed = nextLine({ stage: 3, due: 0, runs: 5 }, false, DAY);
    const again = nextLine(missed, true, DAY + 60_000);
    expect(again.stage).toBe(0);
    expect(again.due).toBeLessThanOrEqual(2 * DAY + 60_000);
  });
  it('na data certa a espera cresce', () => {
    const first = nextLine(undefined, true, 0);
    expect(nextLine(first, true, first.due).stage).toBe(1);
  });
});

it('lance tão bom quanto o do repertório, ou melhor, não é erro', () => {
  expect(asGood(0, 14)).toBe(true);
  expect(asGood(1.5, 0)).toBe(true);
  expect(asGood(6, 0)).toBe(false);
  expect(asGood(null, 0)).toBe(false);
});

describe('repertório contra as partidas', () => {
  const london = REPERTOIRES.find((item) => item.id === 'w-london')!;
  const game = (id: string, moves: string, over: Partial<SavedGame> = {}): SavedGame => ({ id, createdAt: Number(id), source: 'bot', white: '', black: '', result: '*', plies: 0, userColor: 'w', pgn: `[White "eu"]\n\n${moves} *`, ...over });
  it('diz em que lance a pessoa saiu e junta as repetições', () => {
    const result = compareGames(london, [game('1', '1. d4 d5 2. Bf4 Nf6 3. h4 e6'), game('2', '1. d4 d5 2. Bf4 Nf6 3. h4 c5')]);
    expect(result).toMatchObject({ games: 2, kept: 0 });
    expect(result.habits).toHaveLength(1);
    expect(result.habits[0]).toMatchObject({ ply: 4, played: 'h4', times: 2, gameId: '2' });
    expect(result.habits[0].expected).toContain('e3');
  });
  it('não conta outra abertura, outra cor nem posição montada', () => {
    expect(compareGames(london, [game('1', '1. d4 d5 2. c4 e6'), game('2', '1. d4 d5 2. Bf4 Nf6 3. h4', { userColor: 'b' }), game('3', '[FEN "8/8/8/8/8/8/8/K1k5 w - - 0 1"]\n\n1. d4 d5 2. Bf4 Nf6 3. h4')]).games).toBe(0);
  });
  it('se quem saiu foi o adversário, a pessoa seguiu a linha', () => {
    expect(compareGames(london, [game('1', '1. d4 d5 2. Bf4 a5 3. h4')])).toMatchObject({ games: 1, kept: 1, habits: [] });
  });
});
