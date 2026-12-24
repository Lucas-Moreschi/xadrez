import { describe, expect, it } from 'vitest';
import type { LearnState } from '../learn/progress';
import type { SavedGame } from '../storage/games';
import { DEFAULT_PROFILE } from '../storage/profile';
import { newAchievements } from './achievements';

const learn = { loaded: true, lessons: new Map(), reviews: new Map() } as unknown as LearnState;
const win = (change: Partial<SavedGame>): SavedGame => ({ id: 'a', createdAt: 1, source: 'bot', white: 'Você', black: 'Olga', result: '1-0', userColor: 'w', botRating: 2050, plies: 40, pgn: '1. e4 e5 1-0', ...change });
const earned = (games: SavedGame[], solved = 0, achievements = {}) => Object.keys(newAchievements({ profile: { ...DEFAULT_PROFILE, puzzle: { r: 700, n: 10 }, achievements }, learn, games, solved, rushBest: 0, analyzed: 0 })).sort();

describe('conquistas de vitória contra bots', () => {
  it('partida de posição montada não vale nenhuma', () => {
    expect(earned([win({ rated: false, pgn: '[FEN "7k/5Q2/6K1/8/8/8/8/8 w - - 0 1"]\n\n1. Qg7# 1-0' })])).toEqual([]);
  });
  it('com ajuda, só a primeira vitória', () => {
    expect(earned([win({ rated: false })])).toEqual(['botWin']);
  });
  it('valendo rating, todas até a força do bot; derrota e empate não', () => {
    expect(earned([win({ rated: true })])).toEqual(['bot1000', 'bot1500', 'bot2000', 'botWin']);
    expect(earned([win({ rated: true, result: '0-1' }), win({ rated: true, result: '1/2-1/2' })])).toEqual([]);
  });
});

it('problemas resolvidos contam acertos, não tentativas', () => {
  expect(earned([], 9)).not.toContain('puzzles10');
  expect(earned([], 10)).toContain('puzzles10');
});

it('conquista já ganha não é refeita nem perdida', () => {
  expect(earned([], 0, { bot2000: 5, puzzles10: 5 })).toEqual([]);
});
