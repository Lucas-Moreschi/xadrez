import { afterEach, describe, expect, it, vi } from 'vitest';
import { timeLeft } from '../chess/clock';
import { GUIDED_GAME } from './guide';
import { botGameReducer, initialState, isUserTurn, persistBotGame, restoreBotGame, STORAGE_KEY, undoPlies, type BotGameAction, type BotGameState } from './botGame';

const run = (state: BotGameState, ...actions: BotGameAction[]) => actions.reduce(botGameReducer, state);
const move = (from: string, to: string, ply: number, now = 0): BotGameAction => ({
  type: 'move',
  move: { from, to },
  ply,
  now,
});

describe('partida contra o bot', () => {
  it('começa, aceita lances legais e recusa ilegais', () => {
    let state = run(initialState(), { type: 'start', userColor: 'w', now: 0 });
    expect(state.phase).toBe('playing');
    expect(isUserTurn(state)).toBe(true);
    state = run(state, move('e2', 'e4', 0));
    expect(state.moves).toEqual(['e4']);
    expect(isUserTurn(state)).toBe(false);
    expect(run(state, move('e2', 'e4', 1)).moves).toEqual(['e4']);
  });
  it('descarta lance calculado para uma posição que já mudou', () => {
    const state = run(initialState(), { type: 'start', userColor: 'w', now: 0 }, move('e2', 'e4', 0));
    expect(run(state, move('e7', 'e5', 0)).moves).toEqual(['e4']);
    expect(run(state, move('e7', 'e5', 1)).moves).toEqual(['e4', 'e5']);
  });
  it('termina no mate', () => {
    const state = run(
      initialState(),
      { type: 'start', userColor: 'b', now: 0 },
      move('f2', 'f3', 0),
      move('e7', 'e5', 1),
      move('g2', 'g4', 2),
      move('d8', 'h4', 3),
    );
    expect(state.phase).toBe('over');
    expect(state.outcome).toEqual({ result: '0-1', reason: 'checkmate', winner: 'b' });
    expect(run(state, move('a2', 'a3', 4)).moves).toHaveLength(4);
  });
  it('volta lance só sem relógio', () => {
    let state = run(initialState(), { type: 'start', userColor: 'w', now: 0 });
    expect(undoPlies(state)).toBe(0);
    state = run(state, move('e2', 'e4', 0));
    expect(undoPlies(state)).toBe(1);
    state = run(state, move('e7', 'e5', 1));
    expect(undoPlies(state)).toBe(2);
    expect(run(state, { type: 'undo' }).moves).toEqual([]);

    const timed = run(
      initialState({ color: 'w', level: 3, timeControl: '3+0' }),
      { type: 'start', userColor: 'w', now: 0 },
      move('e2', 'e4', 0, 1000),
    );
    expect(undoPlies(timed)).toBe(0);
    expect(run(timed, { type: 'undo' }).moves).toEqual(['e4']);
  });
  it('de pretas, não volta o primeiro lance do bot', () => {
    const state = run(initialState(), { type: 'start', userColor: 'b', now: 0 }, move('e2', 'e4', 0));
    expect(undoPlies(state)).toBe(0);
  });
  it('conta o tempo e perde na queda de seta', () => {
    const config = { color: 'w', level: 3, timeControl: '1+0' } as const;
    let state = run(initialState(config), { type: 'start', userColor: 'w', now: 0 }, move('e2', 'e4', 0, 5000));
    expect(state.clock?.remaining.w).toBe(55_000);
    expect(state.clock?.active).toBe('b');
    expect(run(state, { type: 'flag', now: 30_000 }).phase).toBe('playing');
    state = run(state, { type: 'flag', now: 65_001 });
    expect(state.outcome).toEqual({ result: '1-0', reason: 'time', winner: 'w' });
    expect(state.clock?.active).toBeNull();
    expect(state.clock?.remaining.b).toBe(0);
  });
  it('lance que chega depois da seta cair não vale', () => {
    const config = { color: 'w', level: 3, timeControl: '1+0' } as const;
    const state = run(initialState(config), { type: 'start', userColor: 'w', now: 0 }, move('e2', 'e4', 0, 61_000));
    expect(state.moves).toEqual([]);
    expect(state.outcome?.reason).toBe('time');
    expect(state.outcome?.winner).toBe('b');
  });
  it('desistir dá a vitória ao bot', () => {
    const state = run(initialState(), { type: 'start', userColor: 'w', now: 0 }, { type: 'resign', now: 1 });
    expect(state.outcome).toEqual({ result: '0-1', reason: 'resign', winner: 'b' });
  });
  it('voltar para a configuração limpa a partida', () => {
    const state = run(
      initialState(),
      { type: 'start', userColor: 'b', now: 0 },
      move('e2', 'e4', 0),
      { type: 'resign', now: 1 },
      { type: 'setup' },
    );
    expect(state).toMatchObject({ phase: 'setup', moves: [], outcome: null, userColor: 'b' });
  });
  it('cancelar no começo não deixa resultado; depois disso só desistindo', () => {
    const start = run(initialState(), { type: 'start', userColor: 'w', now: 0 }, move('e2', 'e4', 0), move('e7', 'e5', 1), move('g1', 'f3', 2));
    expect(botGameReducer(start, { type: 'abort' })).toMatchObject({ phase: 'setup', moves: [], outcome: null });
    const later = run(start, move('b8', 'c6', 3));
    expect(botGameReducer(later, { type: 'abort' })).toBe(later);
  });
  it('empate por acordo só vale para a posição em que foi proposto', () => {
    const start = run(initialState(), { type: 'start', userColor: 'w', now: 0 }, move('e2', 'e4', 0));
    expect(botGameReducer(start, { type: 'draw', ply: 0, now: 1 })).toBe(start);
    expect(botGameReducer(start, { type: 'draw', ply: 1, now: 1 }).outcome).toEqual({ result: '1/2-1/2', reason: 'agreement', winner: null });
  });
});

describe('relógio com o app fechado', () => {
  const box = new Map<string, string>();
  vi.stubGlobal('localStorage', { getItem: (key: string) => box.get(key) ?? null, setItem: (key: string, value: string) => void box.set(key, value) });
  afterEach(() => box.clear());

  const timed = initialState({ color: 'w', level: 3, timeControl: '5+0', bot: 'b250' });
  const mine = run(timed, { type: 'start', userColor: 'w', now: 1000 });
  const bots = run(mine, move('e2', 'e4', 0, 2000));

  it('na vez da pessoa o tempo continua correndo', () => {
    persistBotGame(mine, 3000);
    const back = restoreBotGame(63_000);
    expect(timeLeft(back.clock!, 'w', 63_000)).toBe(timeLeft(mine.clock!, 'w', 63_000));
    expect(timeLeft(back.clock!, 'w', 63_000)).toBeLessThan(5 * 60_000);
  });
  it('fechar o app na vez do bot não vira vitória grátis', () => {
    persistBotGame(bots, 3000);
    const later = 60 * 60_000;
    const back = restoreBotGame(later);
    expect(timeLeft(back.clock!, 'b', later)).toBeGreaterThan(4 * 60_000);
    expect(run(back, { type: 'flag', now: later }).phase).toBe('playing');
  });
  it('o tempo parado na vez do bot é devolvido, na vez da pessoa não', () => {
    const now = 602_000;
    expect(run(bots, { type: 'flag', now }).phase).toBe('over');
    expect(run(bots, { type: 'pause', ms: 590_000 }, { type: 'flag', now }).phase).toBe('playing');
    expect(run(mine, { type: 'pause', ms: 590_000 }, { type: 'flag', now }).phase).toBe('over');
  });
  it('partida guardada antes desta regra abre sem descontar tempo', () => {
    box.set(STORAGE_KEY, JSON.stringify(mine));
    const later = 60 * 60_000;
    expect(timeLeft(restoreBotGame(later).clock!, 'w', later)).toBeGreaterThan(4 * 60_000);
  });
});

describe('partida guiada', () => {
  it('começa com as orientações abertas e não contamina a próxima partida', () => {
    const state = run(initialState(), { type: 'start', userColor: 'w', now: 0, config: GUIDED_GAME }, { type: 'closeTip', id: 'move' });
    expect(state.config).toMatchObject({ guided: true, timeControl: 'none', bot: 'b250' });
    expect(state.closedTips).toEqual(['move']);
    expect(run(state, { type: 'setup' }).config.guided).toBeUndefined();
    expect(run(state, { type: 'abort' }).config.guided).toBeUndefined();
  });
});
