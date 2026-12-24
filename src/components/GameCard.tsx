import { Link } from 'react-router-dom';
import { countOf, outcomeOf, rhythmOfGame } from '../analysis/digest';
import type { MoveClass } from '../analysis/review';
import { useI18n, type MessageKey } from '../i18n';
import type { SavedGame } from '../storage/games';
import { gameDate, playerNames, resultLabel } from '../pages/Games';
import { ClassIcon } from './ClassIcon';
import { MiniBoard } from './MiniBoard';

const HIGHLIGHTS: MoveClass[] = ['brilliant', 'great', 'miss', 'mistake', 'blunder'];

/** Uma partida na lista: a posição final, quem jogou, como acabou e os lances que marcaram. */
export function GameCard({ game, waiting, onAnalyze }: { game: SavedGame; waiting: boolean; onAnalyze: () => void }) {
  const i18n = useI18n();
  const { t, tx, count, lang } = i18n;
  const names = playerNames(game, i18n);
  const outcome = outcomeOf(game);
  const rhythm = rhythmOfGame(game);
  const player = (side: 'w' | 'b') => {
    const elo = side === 'w' ? game.whiteElo : game.blackElo;
    return (
      <span className={`partida__lado${game.userColor === side ? ' partida__lado--eu' : ''}`}>
        <span className={`strip__dot strip__dot--${side}`} aria-hidden="true" />
        <span className="partida__nome">{side === 'w' ? names.white : names.black}</span>
        {elo && <small>{elo}</small>}
        {typeof game.accuracy?.[side] === 'number' && <span className="partida__precisao" title={t('review.accuracy')}>{game.accuracy[side].toFixed(0)}%</span>}
      </span>
    );
  };
  const marks = HIGHLIGHTS.map((kind) => [kind, countOf(game, kind)] as const).filter(([, n]) => n > 0);
  return (
    <li className="partida">
      {game.digest ? <MiniBoard fen={game.digest.fen} orientation={game.userColor} /> : <span className="mini" />}
      <div className="partida__corpo">
        <p className="partida__topo">
          <span className={`partida__fim partida__fim--${outcome ?? 'sem'}`}>{outcome ? t(`games.outcome.${outcome}`) : resultLabel(game.result)}</span>
          <span>{gameDate(game, lang)}</span>
        </p>
        <Link to={`/partidas/${game.id}`} className="partida__link">
          {player('w')}
          {player('b')}
        </Link>
        <p className="partida__sobre">{[game.digest?.opening && tx(game.digest.opening), rhythm && t(`time.${rhythm}` as MessageKey), count('games.moves', Math.ceil(game.plies / 2))].filter(Boolean).join(', ')}</p>
        {game.accuracy ? (
          marks.length > 0 && (
            <ul className="partida__marcas">
              {marks.map(([kind, n]) => (
                <li key={kind} title={t(`class.${kind}`)}>
                  <ClassIcon kind={kind} /> {n}
                  <span className="visually-hidden"> {t(`class.${kind}`)}</span>
                </li>
              ))}
            </ul>
          )
        ) : game.plies > 0 ? (
          <button type="button" className="linkbtn partida__analisar" disabled={waiting} onClick={onAnalyze}>
            {t(waiting ? 'review.waiting' : 'review.analyze')}
          </button>
        ) : null}
      </div>
    </li>
  );
}
