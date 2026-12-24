import type { Lesson, Step, TestStep } from './types';

// Sorteio da prova: a mesma semente dá sempre a mesma prova, então dá para sair no meio e voltar.

/** Números de 0 a 1, sempre os mesmos para a mesma semente. */
function dice(seed: number): () => number {
  let state = seed * 0x9e3779b9;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let n = Math.imul(state ^ (state >>> 15), 1 | state);
    n = (n + Math.imul(n ^ (n >>> 7), 61 | n)) ^ n;
    return ((n ^ (n >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffle<T>(list: readonly T[], roll: () => number): T[] {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(roll() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** O enunciado depende do que veio antes ("a mesma posição", "agora de pretas"). */
const FOLLOWS =
  /^(você joga de pretas\. )?(agora|outr[ao]|de novo|recapture|etapa|diagnóstico|a segunda perna|na mesma|mesma|mudou|e se)(?![\p{L}])|(?<![\p{L}])(a mesma (posição|situação|ideia|dupla|defesa|peça|abertura)|o mesmo|na aula|a aula|da aula|esta aula|mudou um|de novo|mais uma vez|também (existe|funciona)|do outro lado|agora (com|contra|de|dê)|desta vez|dessa vez|(passo|exercício|posição|pergunta) anterior)(?![\p{L}])/iu;
export const standsAlone = (step: Step): boolean => !FOLLOWS.test(step.text.pt);

/** "Nenhum dos dois" e "os dois" falam das outras opções: aí a ordem fica como foi escrita. */
const TIED = /^(nenhum|os dois|as duas|ambos|ambas|todas|todos)(?![\p{L}])/iu;

function shuffleOptions(step: TestStep, roll: () => number): TestStep {
  if (step.type !== 'choice' || step.options.some((option) => TIED.test(option.pt))) return step;
  const order = shuffle(step.options.map((_, i) => i), roll);
  return { ...step, options: order.map((i) => step.options[i]), answer: order.indexOf(step.answer) };
}

const isTest = (step: Step): step is TestStep => step.type === 'move' || step.type === 'line' || step.type === 'squares' || step.type === 'choice';

/** Quantas perguntas da prova dão lugar a exercícios da aula, quando a lição volta para revisão. */
const SWAPS = 2;

/**
 * A prova desta vez: perguntas e opções em outra ordem. Na revisão (`mix`), até duas perguntas dão lugar a exercícios da própria aula.
 * Semente 0 é a prova como foi escrita.
 */
export function drawTest(lesson: Lesson, seed: number, mix: boolean): TestStep[] {
  if (seed === 0) return lesson.test;
  const roll = dice(seed);
  // Pergunta que continua a anterior anda junto com ela.
  let groups: TestStep[][] = [];
  for (const step of lesson.test) {
    if (groups.length > 0 && !standsAlone(step)) groups[groups.length - 1].push(step);
    else groups.push([step]);
  }
  if (mix) {
    const same = (a: TestStep, b: Step) => 'fen' in b && a.fen === b.fen && a.text.pt === b.text.pt;
    const spare = shuffle(
      lesson.steps.filter(isTest).filter((step) => standsAlone(step) && !lesson.test.some((asked) => same(asked, step))),
      roll,
    );
    const free = shuffle(
      groups.flatMap((group, i) => (group.length === 1 ? [i] : [])),
      roll,
    ).slice(0, Math.min(SWAPS, spare.length));
    groups = groups.map((group, i) => (free.includes(i) ? [spare[free.indexOf(i)]] : group));
  }
  return shuffle(groups, roll)
    .flat()
    .map((step) => shuffleOptions(step, roll));
}

/** Uma pergunta boa para medir o nível: faz sentido sozinha e, de preferência, pede um lance. Chutar um lance é difícil. */
export function drawQuestion(lesson: Lesson, seed: number): TestStep | undefined {
  const roll = dice(seed);
  const good = lesson.test.filter(standsAlone);
  const moves = good.filter((step) => step.type !== 'choice');
  const step = shuffle(moves.length > 0 ? moves : good, roll)[0];
  return step && shuffleOptions(step, roll);
}

/** `count` itens da lista, sorteados. */
export const pick = <T,>(list: readonly T[], count: number, seed: number): T[] => shuffle(list, dice(seed)).slice(0, count);
