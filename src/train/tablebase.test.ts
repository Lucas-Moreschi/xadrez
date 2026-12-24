import { afterEach, describe, expect, it, vi } from 'vitest';
import { inTable, judgeMove, probe, readEntry } from './tablebase';

const raw = {
  category: 'win',
  dtm: 13,
  moves: [
    { san: 'Kd5', category: 'draw', dtm: 0 },
    { san: 'Kf5', category: 'loss', dtm: -12 },
    { san: 'Ke3', category: 'blessed-loss', dtm: null },
    { san: 'Kf3', category: 'win', dtm: 5 },
  ],
};

afterEach(() => vi.unstubAllGlobals());

describe('tabela de finais', () => {
  it('cobre até 7 peças e nunca com roque', () => {
    expect(inTable('8/8/4k3/8/4K3/8/4P3/8 w - - 0 1')).toBe(true);
    expect(inTable('7k/ppp5/8/PPP5/8/8/8/7K w - - 0 1')).toBe(false);
    expect(inTable('4k3/8/8/8/8/8/8/4K2R w K - 0 1')).toBe(false);
  });

  it('lê cada lance do ponto de vista de quem joga, e a regra dos 50 lances vira empate', () => {
    const entry = readEntry(raw);
    expect(entry).toMatchObject({ result: 'win', mate: 7 });
    expect(entry?.moves.map((m) => [m.san, m.result, m.mate])).toEqual([
      ['Kf5', 'win', 7],
      ['Kd5', 'draw', null],
      ['Ke3', 'draw', null],
      ['Kf3', 'loss', 3],
    ]);
    expect(readEntry({ category: 'unknown' })).toBeNull();
  });

  it('diz se o lance manteve o resultado e o que mantinha', () => {
    const entry = readEntry(raw)!;
    expect(judgeMove(entry, 'Kf5')).toMatchObject({ kept: true });
    expect(judgeMove(entry, 'Kd5')).toMatchObject({ kept: false, before: 'win', after: 'draw', better: ['Kf5'] });
    expect(judgeMove(entry, 'Qh8')).toBeNull();
  });

  it('manda só a posição com a contagem dos 50 lances, guarda a resposta e não guarda a falha', async () => {
    const fetcher = vi.fn().mockRejectedValueOnce(new Error('sem rede')).mockResolvedValue({ ok: true, json: async () => raw });
    vi.stubGlobal('fetch', fetcher);
    const fen = '8/8/4k3/8/4K3/8/4P3/8 w - - 3 40';
    expect(await probe(fen)).toBeNull();
    expect((await probe(fen))?.result).toBe('win');
    await probe('8/8/4k3/8/4K3/8/4P3/8 w - - 3 61'); // o número do lance não muda nada
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(decodeURIComponent(fetcher.mock.calls[1][0])).toBe('https://tablebase.lichess.ovh/standard?fen=8/8/4k3/8/4K3/8/4P3/8_w_-_-_3_1');
    await probe('8/8/4k3/8/4K3/8/4P3/8 w - - 90 61');
    expect(fetcher).toHaveBeenCalledTimes(3);
  });
});
