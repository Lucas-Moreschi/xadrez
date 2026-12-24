import { describe, expect, it } from 'vitest';
import { gameKey, parsePgn } from '../chess/pgn';
import { lessonsOf } from '../learn/catalog';
import type { LearnState } from '../learn/progress';
import { DEFAULT_PROFILE } from '../storage/profile';
import { learningMoves } from './plan';
import { buildWeek } from './week';

const learned = (done: number) => ({ loaded: true, lessons: new Map(lessonsOf(0).slice(0, done).map((lesson) => [lesson.id, { done: true }])), reviews: new Map() }) as unknown as LearnState;
const never = { ...DEFAULT_PROFILE, placedLevel: 0 };
const kinds = (learn: LearnState, profile = never) => buildWeek({ profile, learn, insights: null, mistakes: 0 }).goals.map((goal) => goal.kind);

describe('quem nunca jogou', () => {
  it('só tem lições até aprender a mover as peças', () => {
    expect(learningMoves(never, learned(8))).toBe(true);
    expect(kinds(learned(0))).toEqual(['lessons']);
  });
  it('depois disso ganha problemas e partidas, mas ainda não finais e aberturas', () => {
    expect(learningMoves(never, learned(9))).toBe(false);
    expect(kinds(learned(9))).toEqual(expect.arrayContaining(['lessons', 'games', 'puzzles']));
    expect(kinds(learned(9))).not.toEqual(expect.arrayContaining(['endgames']));
    expect(kinds(learned(9))).not.toEqual(expect.arrayContaining(['openings']));
  });
  it('quem já resolve problemas não volta para o começo', () => {
    expect(learningMoves({ ...never, puzzle: { r: 900, n: 30 } }, learned(0))).toBe(false);
  });
});

describe('gameKey', () => {
  const pgn = (white: string, moves: string) => gameKey(parsePgn(`[White "${white}"]\n[Black "Beto"]\n[Date "2026.12.01"]\n[Result "*"]\n\n${moves} *`));
  it('reconhece a mesma partida e separa as diferentes', () => {
    expect(pgn('Ana', '1. e4 e5')).toBe(pgn('Ana', '1. e4 {comentário} e5'));
    expect(pgn('Ana', '1. e4 e5')).not.toBe(pgn('Lia', '1. e4 e5'));
    expect(pgn('Ana', '1. e4 e5')).not.toBe(pgn('Ana', '1. e4 c5'));
  });
});
