import type { I18n } from '../i18n';
import type { SavedGame } from '../storage/games';
import { findBot } from './ladder';

/** Nome do bot de uma partida guardada, no idioma atual. */
export function botName(game: Pick<SavedGame, 'botId' | 'botRating' | 'level'>, i18n: I18n): string {
  const bot = findBot(game.botId);
  if (bot) return game.botRating ? `${bot.name} (${game.botRating})` : bot.name;
  return i18n.t('play.bot', { n: game.level ?? 0 });
}
