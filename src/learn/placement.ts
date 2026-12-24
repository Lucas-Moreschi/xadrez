import { loadLesson, type Level } from './catalog';
import { drawQuestion, pick } from './draw';
import type { TestStep } from './types';

// Nivelamento: seis perguntas por nível, sorteadas de lições que medem o que importa para jogar.
// Ficam de fora as que perguntam detalhe de uma lição só (abertura, final raro, etiqueta de torneio).

/** perguntas por nível */
export const PER_LEVEL = 6;
/** acertos que bastam: duas falhas isoladas não derrubam o nível */
export const ENOUGH = 4;

export const POOL: Record<Level, readonly string[]> = {
  0: ['n0-05-rei', 'n0-06-cavalo', 'n0-07-peao', 'n0-08-xeque', 'n0-09-xeque-mate', 'n0-10-empates', 'n0-11-roque', 'n0-12-en-passant-e-promocao', 'n0-13-valor-das-pecas', 'n0-19-pecas-penduradas', 'n0-21-mate-com-cada-peca', 'n0-23-salvar-peca-atacada'],
  1: ['n1-01-garfo', 'n1-02-cravada', 'n1-03-espeto', 'n1-04-ataque-descoberto', 'n1-05-eliminar-o-defensor', 'n1-06-mate-do-corredor', 'n1-07-atacantes-e-defensores', 'n1-08-mate-em-1-e-2', 'n1-11-rotina-antiblunder', 'n1-14-rei-e-peao', 'n1-22-pecas-penduradas', 'n1-30-garfo-de-cavalo'],
  2: ['n2-01-desvio-e-atracao', 'n2-02-interferencia-e-desobstrucao', 'n2-03-lance-intermediario', 'n2-04-raio-x-e-sobrecarga', 'n2-06-sacrificios-no-roque', 'n2-07-mate-em-3', 'n2-08-lances-candidatos', 'n2-13-peoes-fracos', 'n2-16-casas-chave', 'n2-31-corredor-com-sacrificio', 'n2-37-garfo-preparado', 'n2-38-descoberta-com-xeque'],
  3: ['n3-01-peao-da-dama-isolado', 'n3-07-casas-fracas', 'n3-10-presente-grego', 'n3-11-defesa-ativa', 'n3-12-calculo-disciplinado', 'n3-14-finais-de-torre-avancados', 'n3-15-zugzwang-e-triangulacao', 'n3-17-padroes-de-mate-avancados', 'n3-18-atrair-o-rei', 'n3-19-lance-calmo', 'n3-22-finais-de-peoes-contar', 'n3-36-taticas-em-finais-de-torre'],
  4: ['n4-01-calculo-avancado', 'n4-02-iniciativa', 'n4-05-tecnica-de-conversao', 'n4-08-torre-e-peao-contra-torre', 'n4-15-finais-de-peoes-precisos', 'n4-16-finais-de-torre-precisos', 'n4-18-ataque-sem-pressa', 'n4-19-defesa-precisa', 'n4-20-combinacoes-compostas', 'n4-26-descobertas-e-xeque-duplo', 'n4-28-cacada-ao-rei', 'n4-38-sacrificio-temporario'],
};

export const passedLevel = (results: readonly boolean[]): boolean => results.filter(Boolean).length >= ENOUGH;

/** O nível já está decidido: não é preciso responder o resto. */
export const settled = (results: readonly boolean[]): boolean => passedLevel(results) || results.filter((right) => !right).length > PER_LEVEL - ENOUGH;

/** As perguntas de um nível; a mesma semente dá as mesmas perguntas. */
export async function placementQuestions(level: Level, seed: number): Promise<TestStep[]> {
  const lessons = await Promise.all(pick(POOL[level], PER_LEVEL, seed).map(loadLesson));
  return lessons.flatMap((lesson, i) => (lesson && drawQuestion(lesson, seed + i)) ?? []);
}
