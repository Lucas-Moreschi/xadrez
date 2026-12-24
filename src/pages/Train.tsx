import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Piece, type PieceName } from '../components/Piece';
import { useI18n, type MessageKey } from '../i18n';
import { useLearnState } from '../learn/progress';
import { currentLevel } from '../progress/plan';
import { getData } from '../storage/data';
import { useProfile } from '../storage/profile';
import { dueFailed, themeStats, usePuzzleHistory, weakThemes } from '../train/history';
import { THEME_GROUPS, themesFor, type Theme } from '../train/themes';
import type { RushBest } from './PuzzleRush';
import '../styles/treinos.css';

type DrillId = 'puzzles' | 'solto' | 'capturar' | 'ameaca' | 'vision' | 'mistakes' | 'openings' | 'endgames' | 'positions' | 'rush' | 'calc' | 'blind' | 'guess';

interface Drill {
  to: string;
  state?: object;
  piece: PieceName;
  /** o mesmo nome do título da tela */
  title: MessageKey;
  help: MessageKey;
}

const DRILLS: Record<DrillId, Drill> = {
  puzzles: { to: '/treinar/problemas', piece: 'queen', title: 'train.puzzles', help: 'drill.puzzles.help' },
  solto: { to: '/treinar/solto', piece: 'knight', title: 'drill.solto.title', help: 'drill.solto.help' },
  capturar: { to: '/treinar/capturar', piece: 'rook', title: 'drill.capturar.title', help: 'drill.capturar.help' },
  ameaca: { to: '/treinar/ameaca', piece: 'bishop', title: 'drill.ameaca.title', help: 'drill.ameaca.help' },
  vision: { to: '/treinar/visao', piece: 'pawn', title: 'vision.title', help: 'drill.vision.help' },
  mistakes: { to: '/treinar/erros', piece: 'king', title: 'mistakes.title', help: 'drill.mistakes.help' },
  openings: { to: '/treinar/aberturas', piece: 'pawn', title: 'openings.title', help: 'drill.openings.help' },
  endgames: { to: '/treinar/finais', piece: 'king', title: 'endgames.title', help: 'drill.endgames.help' },
  positions: { to: '/treinar/posicoes', piece: 'rook', title: 'positions.title', help: 'positions.card.help' },
  rush: { to: '/treinar/corrida/3', piece: 'rook', title: 'title.rush', help: 'drill.rush.help' },
  calc: { to: '/treinar/calculo', piece: 'bishop', title: 'calc.title', help: 'drill.calc.help' },
  blind: { to: '/jogar', state: { blindfold: true }, piece: 'king', title: 'blind.card.title', help: 'blind.card.help' },
  guess: { to: '/treinar/adivinhe', piece: 'knight', title: 'guess.title', help: 'drill.guess.help' },
};

const GROUPS: Array<{ id: 'see' | 'fix' | 'phases' | 'masters'; drills: DrillId[] }> = [
  { id: 'see', drills: ['solto', 'capturar', 'ameaca', 'vision', 'rush', 'calc', 'blind'] },
  { id: 'fix', drills: ['mistakes'] },
  { id: 'phases', drills: ['openings', 'endgames', 'positions'] },
  { id: 'masters', drills: ['guess'] },
];

/** O que aparece de cara; o resto fica em "Mais treinos". */
const firstDrills = (level: number): DrillId[] =>
  level === 0
    ? ['puzzles', 'solto', 'capturar', 'ameaca', 'vision']
    : level === 1
      ? ['puzzles', 'solto', 'capturar', 'ameaca', 'mistakes', 'openings', 'endgames']
      : ['puzzles', 'mistakes', 'openings', 'endgames', 'rush', 'calc', 'positions'];

const MORE_KEY = 'xadrez.treinos';
const THEMES_KEY = 'xadrez.temas';
/** Voltando de um treino da lista, ela continua aberta. */
const remember = (key: string) => ({
  defaultOpen: sessionStorage.getItem(key) === '1',
  save: (open: boolean) => sessionStorage.setItem(key, open ? '1' : ''),
});

/** Central de treinos: poucos de cara, conforme o nível, e o resto a um toque. */
export default function TrainPage() {
  const { t, tx, count } = useI18n();
  const profile = useProfile();
  const learn = useLearnState();
  const history = usePuzzleHistory();
  const due = dueFailed(history.records).length;
  const [more, setMore] = useState(() => remember(MORE_KEY).defaultOpen);
  const [allThemes, setAllThemes] = useState(() => remember(THEMES_KEY).defaultOpen);
  const [rush, setRush] = useState(0);

  useEffect(() => {
    void Promise.all([3, 5].map((n) => getData<RushBest>('train', `rush:${n}`))).then((runs) => setRush(Math.max(0, ...runs.map((run) => run?.best ?? 0))));
  }, []);

  const level = currentLevel(profile, learn);
  const weak = useMemo(() => weakThemes(themeStats(history.records)).map((stat) => stat.theme), [history.records]);
  if (!learn.loaded) return <div className="page" />;
  const first = firstDrills(level);

  const notes: Partial<Record<DrillId, string>> = {
    puzzles: due > 0 ? count('train.reviewDue', due) : profile.puzzle.n > 0 ? t('train.yourRating', { n: profile.puzzle.r }) : undefined,
    rush: rush > 0 ? t('train.rushBest', { n: rush }) : undefined,
  };

  const row = (id: DrillId) => {
    const drill = DRILLS[id];
    return (
      <li key={id}>
        <Link className={`treino${id === 'puzzles' ? ' treino--main' : ''}`} to={drill.to} state={drill.state}>
          <Piece name={drill.piece} />
          <span className="treino__texto">
            <strong>{t(drill.title)}</strong>
            <span>{t(drill.help)}</span>
          </span>
          {notes[id] && <span className="mao">{notes[id]}</span>}
        </Link>
      </li>
    );
  };
  const themeItem = (theme: Theme) => (
    <li key={theme.id}>
      <Link className="themes__item" to={`/treinar/problemas?tema=${theme.id}`}>
        <strong>{tx(theme.name)}</strong>
        <span>
          {weak.includes(theme.id) && <em className="themes__fraco">{t('drill.topicsWeak')}. </em>}
          {tx(theme.about)}
        </span>
      </Link>
    </li>
  );

  return (
    <div className="page">
      <header className="page__header">
        <div>
          <h1 className="page__title">{t('drill.pageTitle')}</h1>
          <p className="lede">{t('drill.pageLede')}</p>
        </div>
      </header>

      <ul className="treinos__base">{first.map(row)}</ul>

      <details
        className="topics"
        open={more}
        onToggle={(event) => {
          setMore(event.currentTarget.open);
          remember(MORE_KEY).save(event.currentTarget.open);
        }}
      >
        <summary>{t('drill.more')}</summary>
        <div className="treinos topics__body">
          {GROUPS.map((group) => ({ ...group, drills: group.drills.filter((id) => !first.includes(id)) }))
            .filter((group) => group.drills.length > 0)
            .map((group) => (
              <section key={group.id} className={`treinos__grupo treinos__grupo--${group.id}`}>
                <h2 className="themes__title">{t(`drill.group.${group.id}`)}</h2>
                <ul>{group.drills.map(row)}</ul>
              </section>
            ))}
        </div>
      </details>

      <section className="themes">
        <h2 className="themes__title">{t('drill.topics')}</h2>
        <p className="fineprint">{t('drill.topicsHelp')}</p>
        <ul className="themes__list">{themesFor(level, weak).map(themeItem)}</ul>
      </section>
      <details
        className="topics"
        open={allThemes}
        onToggle={(event) => {
          setAllThemes(event.currentTarget.open);
          remember(THEMES_KEY).save(event.currentTarget.open);
        }}
      >
        <summary>{t('drill.topicsAll')}</summary>
        <div className="topics__body">
          {THEME_GROUPS.map((group) => (
            <section key={group.id} className="themes">
              <h2 className="themes__title">{t(`train.group.${group.id}`)}</h2>
              {group.id === 'patterns' && <p className="fineprint">{t('train.patternsHelp')}</p>}
              <ul className={`themes__list${group.id === 'patterns' || group.id === 'tactics' ? '' : ' themes__list--short'}`}>{group.themes.map(themeItem)}</ul>
            </section>
          ))}
        </div>
      </details>
    </div>
  );
}
