import { beforeEach, describe, expect, it, vi } from 'vitest';
import { halfway, park, parked, unpark } from './parked';

const kept = new Map<string, string>();
vi.stubGlobal('localStorage', { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => kept.set(key, value) });

describe('lição pela metade', () => {
  beforeEach(() => kept.clear());

  it('guarda o ponto e o sorteio da prova', () => {
    park('prova:n0-02-torre', 2, [true, false], 5, 77);
    expect(parked('prova:n0-02-torre', 5)).toMatchObject({ index: 2, results: [true, false], seed: 77 });
    expect(parked('prova:n0-02-torre', 6)).toBeNull();
  });
  it('ponto guardado antes de haver sorteio continua valendo', () => {
    kept.set('xadrez.parada', JSON.stringify({ 'aula:n0-02-torre': { index: 3, results: [], total: 8, at: Date.now() } }));
    expect(parked('aula:n0-02-torre', 8)?.seed).toBeUndefined();
    expect(halfway()).toEqual({ lesson: 'n0-02-torre', part: 'aula', index: 3, total: 8 });
  });
  it('mostra a mais recente, ignora o nivelamento e some ao terminar', () => {
    const now = Date.now();
    kept.set(
      'xadrez.parada',
      JSON.stringify({
        'aula:a': { index: 1, results: [], total: 8, at: now - 2000 },
        'prova:b': { index: 1, results: [], total: 5, at: now - 1000 },
        'nivel:1': { index: 1, results: [], total: 6, at: now },
      }),
    );
    expect(halfway()?.lesson).toBe('b');
    unpark('prova:b', 'aula:a');
    expect(halfway()).toBeUndefined();
  });
});
