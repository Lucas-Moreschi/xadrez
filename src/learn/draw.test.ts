import { describe, expect, it } from 'vitest';
import { LESSONS, loadLesson } from './catalog';
import { drawQuestion, drawTest, standsAlone } from './draw';
import type { ChoiceStep, Lesson, TestStep } from './types';

const text = (pt: string) => ({ pt, en: pt });
const choice = (pt: string, options: string[], answer = 0): ChoiceStep => ({ type: 'choice', text: text(pt), options: options.map(text), answer });
const make = (test: TestStep[], steps: Lesson['steps'] = []): Lesson => ({ id: 'x', level: 0, order: 1, title: text('x'), summary: text('x'), minutes: 5, skill: 'rules', steps, test });
const names = (steps: readonly TestStep[]) => steps.map((step) => step.text.pt);
const SEEDS = Array.from({ length: 40 }, (_, i) => i + 1);

describe('prova sorteada', () => {
  const lesson = make([choice('A', ['certa', 'b', 'c']), choice('B', ['certa', 'b', 'c']), choice('A mesma posição, mas jogam as pretas.', ['certa', 'b', 'c']), choice('D', ['certa', 'Nenhum dos dois'])]);

  it('muda a ordem das perguntas e das opções, e a resposta certa continua a mesma', () => {
    const draws = SEEDS.map((seed) => drawTest(lesson, seed, false));
    expect(new Set(draws.map((steps) => names(steps).join())).size).toBeGreaterThan(3);
    expect(new Set(draws.map((steps) => (steps.find((step) => step.text.pt === 'A') as ChoiceStep).answer)).size).toBe(3);
    for (const steps of draws) for (const step of steps as ChoiceStep[]) expect(step.options[step.answer].pt).toBe('certa');
  });
  it('a mesma semente dá a mesma prova; a semente 0 é a original', () => {
    expect(drawTest(lesson, 7, false)).toEqual(drawTest(lesson, 7, false));
    expect(drawTest(lesson, 0, true)).toBe(lesson.test);
  });
  it('pergunta que continua a anterior anda junto com ela, e opção que fala das outras não sai do lugar', () => {
    for (const seed of SEEDS) {
      const steps = drawTest(lesson, seed, false);
      const at = names(steps).indexOf('B');
      expect(names(steps)[at + 1]).toMatch(/^A mesma/);
      expect((steps.find((step) => step.text.pt === 'D') as ChoiceStep).options.map((option) => option.pt)).toEqual(['certa', 'Nenhum dos dois']);
    }
  });
  it('na revisão entram até dois exercícios da aula, sem mudar o tamanho', () => {
    const rich = make(lesson.test, [{ type: 'explain', text: text('Leia') }, choice('Aula 1', ['a', 'b']), choice('Aula 2', ['a', 'b']), choice('Aula 3', ['a', 'b']), choice('Agora de novo', ['a', 'b'])]);
    for (const seed of SEEDS) {
      const steps = names(drawTest(rich, seed, true));
      expect(steps).toHaveLength(4);
      expect(steps.filter((name) => /^Aula/.test(name))).toHaveLength(2);
      expect(steps).not.toContain('Agora de novo');
    }
  });
  it('reconhece o enunciado que depende do anterior', () => {
    const alone = (pt: string) => standsAlone(choice(pt, ['a', 'b']));
    expect(['A mesma ideia, mas quem entra em c6 é a torre.', 'O mesmo desenho da cravada em g6.', 'Mudou um detalhe: a torre preta está em c2.', 'Você joga de pretas. Agora contra o roque pequeno.', 'Agora dê o mate que a aula mostrou.'].filter(alone)).toEqual([]);
    expect(alone('O rei e a dama pretos estão na mesma diagonal. Ganhe a dama.')).toBe(true);
    expect(alone('As brancas podem fazer o roque grande agora?')).toBe(true);
  });
});

describe('lições de verdade', () => {
  it('toda prova sorteada tem o mesmo tamanho e as mesmas respostas', async () => {
    for (const { id, testCount, stepCount } of LESSONS) {
      const lesson = (await loadLesson(id))!;
      expect([id, lesson.id, lesson.steps.length, lesson.test.length]).toEqual([id, id, stepCount, testCount]);
      expect(drawTest(lesson, 5, true)).toHaveLength(testCount);
      const right = new Set(lesson.test.flatMap((step) => (step.type === 'choice' ? [step.text.pt + step.options[step.answer].pt] : [])));
      for (const step of drawTest(lesson, 5, false)) if (step.type === 'choice') expect(right.has(step.text.pt + step.options[step.answer].pt)).toBe(true);
    }
  });
  it('lição que não existe não é erro de rede', async () => {
    expect(await loadLesson('n9-99-nada')).toBeUndefined();
  });
  it('a pergunta do nivelamento faz sentido sozinha', async () => {
    const lesson = (await loadLesson('n0-09-xeque-mate'))!;
    for (const seed of SEEDS) expect(drawQuestion(lesson, seed)?.type).not.toBe('choice');
  });
});
