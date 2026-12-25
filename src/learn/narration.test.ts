import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { clipKey, cuesOf, sentencesOf, type Clip } from './narration';

const clip = (text: string): Clip => ({ t: sentencesOf(text).map(() => null), d: text.length / 14 });
/** as casas acesas, na ordem, sem os momentos em que apaga */
const lit = (text: string, fen?: string, side: 'w' | 'b' = 'w') =>
  cuesOf(text, clip(text), { fen, side })
    .map((cue) => cue.squares.join(' '))
    .filter(Boolean);

describe('narração', () => {
  it('não corta a frase no número do lance', () => {
    expect(sentencesOf('Escreve-se assim: 1. [e4] [e5] 2. [Nf3] [Nc6]. Quem jogou?')).toHaveLength(2);
  });

  it('soma as casas citadas em seguida e segue a diagonal', () => {
    expect(lit('Sobram d1 e f1.')).toEqual(['d1', 'd1 f1']);
    expect(lit('Ela vai de a1 até c3.').at(-1)).toBe('a1 b2 c3');
    expect(lit('O cavalo vai de g1 até e2.').at(-1)).toBe('g1 e2'); // salto não é linha
  });

  it('sabe quando "coluna e" é a letra e quando é só "e"', () => {
    expect(lit('A seta mostra a coluna e.').at(-1)).toBe('e1 e2 e3 e4 e5 e6 e7 e8');
    expect(lit('Eles fecham a coluna e a fileira.')).toEqual([]);
  });

  it('só acende a peça quando não há dúvida de qual é', () => {
    const fen = '4k3/8/8/8/3r4/8/8/R3K3 w - - 0 1';
    expect(lit('A torre anda reto.', fen)).toEqual([]);
    expect(lit('A torre preta ataca.', fen)).toEqual(['d4']);
    expect(lit('A sua torre ataca.', fen)).toEqual(['a1']);
    expect(lit('A sua torre ataca.', fen, 'b')).toEqual(['d4']);
  });

  it('os momentos nunca voltam no tempo', () => {
    const text = 'A diagonal passa por e2, d3 e c4. A fileira 1 fica na coluna b, embaixo.';
    const times = cuesOf(text, { t: [0, 5.2], d: 9 }, { side: 'w' }).map((cue) => cue.at);
    expect(times).toEqual([...times].sort((a, b) => a - b));
  });

  it('toda gravação listada existe e pertence a um texto do curso', () => {
    const texts = new Set<string>();
    const walk = (value: unknown): void => {
      if (!value || typeof value !== 'object') return;
      if ('pt' in value && typeof value.pt === 'string') texts.add(clipKey(value.pt));
      Object.values(value).forEach(walk);
    };
    for (const file of readdirSync('content/lessons', { recursive: true, encoding: 'utf8' })) if (file.endsWith('.json')) walk(JSON.parse(readFileSync(`content/lessons/${file}`, 'utf8')));
    for (const file of readdirSync('content/voz')) {
      const clips = JSON.parse(readFileSync(`content/voz/${file}`, 'utf8')) as Record<string, Clip>;
      expect(Object.keys(clips).filter((key) => !texts.has(key) || !existsSync(`public/voz/${key}.mp3`))).toEqual([]);
    }
  });
});
