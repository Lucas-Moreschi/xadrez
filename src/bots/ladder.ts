import type { Text } from '../i18n';

/** O jeito de jogar: um pequeno gosto pessoal somado à escolha dos lances, sem mudar a força. */
export type Style = 'balanced' | 'attacker' | 'solid' | 'trader';

export interface Bot {
  id: string;
  name: string;
  /** rating de blitz na escala do Chess.com (0 para o motor sem limite) */
  rating: number;
  style: Style;
  blurb: Text;
  /** o motor sem freio: não tem rating e a partida não vale pontos */
  max?: boolean;
}

const bot = (rating: number, name: string, style: Style, pt: string, en: string): Bot => ({
  id: `b${rating}`,
  name,
  rating,
  style,
  blurb: { pt, en },
});

/** A escada de bots, do mais fraco ao mais forte. O rating é o do blitz do Chess.com que cada um representa. */
export const BOTS: Bot[] = [
  bot(250, 'Tico', 'balanced', 'Acabou de aprender como as peças andam. Entrega peça toda hora.', 'Just learned how the pieces move. Gives pieces away all the time.'),
  bot(400, 'Bia', 'trader', 'Captura tudo o que aparece, sem olhar o que vem depois.', 'Takes everything in sight without looking at what comes next.'),
  bot(550, 'Zeca', 'attacker', 'Sai dando xeque e atacando. Esquece de defender.', 'Charges in with checks and attacks. Forgets to defend.'),
  bot(700, 'Lia', 'balanced', 'Já não entrega a dama de graça, mas cai em garfo e cravada.', 'No longer hangs the queen for free, but falls for forks and pins.'),
  bot(850, 'Duda', 'solid', 'Faz o roque cedo e espera você errar.', 'Castles early and waits for your mistake.'),
  bot(1000, 'Nino', 'trader', 'Gosta de trocar peças e chegar logo no final.', 'Likes to trade pieces and reach the endgame fast.'),
  bot(1150, 'Rosa', 'attacker', 'Ataca o rei sempre que pode. Pune rei no centro.', 'Goes for the king whenever possible. Punishes a king left in the centre.'),
  bot(1300, 'Caio', 'balanced', 'Enxerga táticas de dois lances. Erra as mais fundas.', 'Sees two-move tactics. Misses the deeper ones.'),
  bot(1450, 'Mila', 'solid', 'Joga firme e não dá nada de graça.', 'Plays steadily and gives nothing for free.'),
  bot(1600, 'Tomás', 'attacker', 'Sacrifica quando sente cheiro de ataque.', 'Sacrifices when an attack is in the air.'),
  bot(1750, 'Íris', 'balanced', 'Jogadora de clube. Poucos erros grosseiros.', 'A club player. Few big mistakes.'),
  bot(1900, 'Hugo', 'solid', 'Aperta devagar e converte vantagem pequena.', 'Squeezes slowly and converts small advantages.'),
  bot(2050, 'Olga', 'attacker', 'Iniciativa acima de material.', 'Initiative over material.'),
  bot(2200, 'Raul', 'balanced', 'Nível de candidato a mestre no blitz.', 'Candidate-master level at blitz.'),
  bot(2400, 'Vera', 'solid', 'Nível de mestre. Quase não erra tática.', 'Master level. Almost never misses a tactic.'),
  {
    id: 'max',
    name: 'Stockfish',
    rating: 0,
    style: 'balanced',
    max: true,
    blurb: { pt: 'O motor sem freio, muito acima de qualquer humano. Não vale rating.', en: 'The engine at full strength, far above any human. Unrated.' },
  },
];

export const findBot = (id: string | undefined): Bot | undefined => BOTS.find((item) => item.id === id);

/** O bot indicado para um jogador: o de rating mais próximo. */
export function suggestBot(rating: number): Bot {
  const rated = BOTS.filter((item) => !item.max);
  return rated.reduce((best, item) => (Math.abs(item.rating - rating) < Math.abs(best.rating - rating) ? item : best));
}
