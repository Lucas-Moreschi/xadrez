import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SavedGame } from '../storage/games';
import { countOf, digestOf, filterGames, outcomeOf, type GameFilter } from './digest';
import { fetchByLink, parseGameLink } from './importers';
import { MOVE_CLASSES, type MoveClass } from './review';
import { parsePgn } from '../chess/pgn';

describe('link de partida', () => {
  it('reconhece as formas que os sites usam', () => {
    const live = { site: 'chesscom', id: '123456789', daily: false };
    expect(parseGameLink('https://www.chess.com/game/live/123456789')).toEqual(live);
    expect(parseGameLink(' chess.com/live/game/123456789?username=ana ')).toEqual(live);
    expect(parseGameLink('https://www.chess.com/analysis/game/live/123456789?tab=review')).toEqual(live);
    expect(parseGameLink('https://www.chess.com/analysis/game/live/123456789/review')).toEqual(live);
    expect(parseGameLink('https://www.chess.com/game/123456789')).toEqual(live);
    expect(parseGameLink('https://www.chess.com/game/daily/123456789')).toEqual({ ...live, daily: true });
    const lichess = { site: 'lichess', id: 'q7ZvsdUF', daily: false };
    expect(parseGameLink('https://lichess.org/q7ZvsdUF')).toEqual(lichess);
    expect(parseGameLink('https://lichess.org/q7ZvsdUF/black#12')).toEqual(lichess);
    expect(parseGameLink('lichess.org/q7ZvsdUFabcd')).toEqual(lichess);
  });

  it('recusa o que não é partida', () => {
    for (const text of ['', 'oi', 'https://www.chess.com/member/ana', 'https://lichess.org/training', 'https://lichess.org/@/ana', 'https://exemplo.com/game/live/123456789', 'https://naochess.com/game/live/123456789'])
      expect(parseGameLink(text), text).toBeNull();
  });
});

describe('partida do Chess.com pelo link', () => {
  afterEach(() => vi.unstubAllGlobals());
  const month = (n: number) => `https://api.chess.com/pub/player/ana/games/2025/${n}`;
  const game = (id: number, kind = 'live') => ({ url: `https://www.chess.com/game/${kind}/${id}`, pgn: '1. e4 e5 *', end_time: 1, rules: 'chess', time_class: kind === 'daily' ? 'daily' : 'blitz' });
  const serve = (months: Record<string, unknown[]>) => {
    const asked: string[] = [];
    vi.stubGlobal('fetch', async (url: string) => {
      asked.push(String(url));
      const games = months[String(url)];
      return new Response(JSON.stringify(games ? { games } : { archives: Object.keys(months) }), { status: 200 });
    });
    return asked;
  };

  it('acha o mês sem baixar todos', async () => {
    const months = Object.fromEntries(Array.from({ length: 32 }, (_, i) => [month(i + 1), [game(1000 + i * 100), game(1050 + i * 100)]]));
    const asked = serve(months);
    const found = await fetchByLink({ site: 'chesscom', id: '1350', daily: false }, 'Ana');
    expect(found.id).toBe('chesscom-1350');
    expect(asked.length).toBeLessThanOrEqual(7);
  });

  it('mês sem partidas ao vivo não atrapalha a busca', async () => {
    serve({ [month(1)]: [game(1000)], [month(2)]: [], [month(3)]: [game(77, 'daily')], [month(4)]: [game(4000)] });
    expect((await fetchByLink({ site: 'chesscom', id: '1000', daily: false }, 'ana')).id).toBe('chesscom-1000');
    expect((await fetchByLink({ site: 'chesscom', id: '4000', daily: false }, 'ana')).id).toBe('chesscom-4000');
    expect((await fetchByLink({ site: 'chesscom', id: '77', daily: true }, 'ana')).id).toBe('chesscom-77');
  });

  it('avisa quando a partida não é desse jogador', async () => {
    serve({ [month(1)]: [game(1000)], [month(2)]: [game(3000)] });
    await expect(fetchByLink({ site: 'chesscom', id: '2000', daily: false }, 'ana')).rejects.toMatchObject({ kind: 'gameNotFound' });
  });
});

describe('filtros da lista de partidas', () => {
  const none = Object.fromEntries(MOVE_CLASSES.map((kind) => [kind, 0])) as Record<MoveClass, number>;
  const make = (id: string, extra: Partial<SavedGame>): SavedGame =>
    ({ id, createdAt: 0, source: 'chesscom', white: 'ana', black: 'José', result: '1-0', pgn: '', plies: 2, userColor: 'w', ...extra }) as SavedGame;
  const counts = (w: Partial<typeof none>, b: Partial<typeof none>) => ({ fen: '', counts: { w: { ...none, ...w }, b: { ...none, ...b } } });
  const games = [
    make('a', { digest: counts({ brilliant: 1 }, {}), accuracy: { w: 70, b: 60 }, timeClass: 'blitz' }),
    make('b', { digest: counts({}, { brilliant: 2 }), accuracy: { w: 90, b: 60 }, black: 'Rui', timeClass: 'rapid' }),
    make('c', { result: '1/2-1/2', source: 'bot' }),
    make('d', { userColor: undefined, digest: counts({}, { brilliant: 3 }) }),
  ];
  const all: GameFilter = { text: '', outcome: '', source: '', rhythm: '', kind: '', sort: '' };
  const ids = (filter: Partial<GameFilter>) => filterGames(games, { ...all, ...filter }, (game) => [game.white, game.black]).map((game) => game.id).join('');

  it('busca por nome sem ligar para acento', () => {
    expect(ids({ text: 'jose' })).toBe('acd');
    expect(ids({ text: ' RUI ' })).toBe('b');
  });

  it('lance brilhante do adversário não conta como seu', () => {
    expect(ids({ kind: 'brilliant' })).toBe('ad');
    expect(countOf(games[1], 'brilliant')).toBe(0);
    // Resumo guardado antes de existir a "chance perdida"
    const { miss: _, ...old } = none;
    expect(countOf(make('v', { digest: { fen: '', counts: { w: old, b: old } as never } }), 'miss')).toBe(0);
    expect(ids({ kind: 'brilliant', sort: 'moves' })).toBe('da');
  });

  it('resultado, origem, ritmo e ordem', () => {
    expect(ids({ outcome: 'win' })).toBe('ab');
    expect(ids({ outcome: 'draw' })).toBe('c');
    expect(outcomeOf(games[3])).toBeNull();
    expect(ids({ source: 'bot' })).toBe('c');
    expect(ids({ rhythm: 'rapid' })).toBe('b');
    expect(ids({ sort: 'old' })).toBe('dcba');
    expect(ids({ sort: 'accuracy' }).slice(0, 2)).toBe('ba');
  });

  it('resumo da partida traz a posição final e a abertura', () => {
    const digest = digestOf(parsePgn('1. e4 c5 2. Nf3 *'), null);
    expect(digest.opening?.en).toContain('Sicilian');
    expect(digest.fen).toContain('5N2');
    expect(digest.counts).toBeUndefined();
  });
});
