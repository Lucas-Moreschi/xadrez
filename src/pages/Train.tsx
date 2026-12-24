import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Piece, type PieceName } from '../components/Piece';
import { useI18n, type MessageKey } from '../i18n';
import { getData } from '../storage/data';
import { useProfile } from '../storage/profile';
import { dueFailed, usePuzzleHistory } from '../train/history';
import { THEME_GROUPS } from '../train/themes';
import type { RushBest } from './PuzzleRush';

interface Drill {
  to: string;
  state?: object;
  piece: PieceName;
  title: MessageKey;
  help: MessageKey;
  /** número da pessoa neste treino, quando já existe */
  note?: string;
}

const MORE_KEY = 'xadrez.treinos';
/** Os que servem para qualquer nível; o resto fica em "Mais treinos". */
const BASICS: MessageKey[] = ['drill.puzzles', 'drill.vision', 'drill.mistakes', 'drill.openings', 'drill.endgames'];

/** Central de treinos, separada pelo que a pessoa quer melhorar. */
export default function TrainPage() {
  const { t, tx, count } = useI18n();
  const profile = useProfile();
  const history = usePuzzleHistory();
  const due = dueFailed(history.records).length;
  // Voltando de um treino da lista, ela continua aberta.
  const [open, setOpen] = useState(() => sessionStorage.getItem(MORE_KEY) === '1');
  const [rush, setRush] = useState<RushBest | undefined>();

  useEffect(() => {
    void getData<RushBest>('train', 'rush:3').then(setRush);
  }, []);

  const groups: Array<{ id: 'see' | 'fix' | 'phases' | 'masters'; drills: Drill[] }> = [
    {
      id: 'see',
      drills: [
        { to: '/treinar/problemas', piece: 'queen', title: 'drill.puzzles', help: 'drill.puzzles.help', note: profile.puzzle.n > 0 ? t('train.yourRating', { n: profile.puzzle.r }) : undefined },
        { to: '/treinar/corrida/3', piece: 'rook', title: 'drill.rush', help: 'drill.rush.help', note: rush ? t('train.rushBest', { n: rush.best }) : undefined },
        { to: '/treinar/corrida/5', piece: 'rook', title: 'drill.rush5', help: 'drill.rush5.help' },
        { to: '/treinar/calculo', piece: 'bishop', title: 'drill.calc', help: 'drill.calc.help' },
        { to: '/treinar/visao', piece: 'pawn', title: 'drill.vision', help: 'drill.vision.help' },
        { to: '/jogar', state: { blindfold: true }, piece: 'king', title: 'blind.card.title', help: 'blind.card.help' },
      ],
    },
    {
      id: 'fix',
      drills: [
        { to: '/treinar/erros', piece: 'king', title: 'drill.mistakes', help: 'drill.mistakes.help' },
        { to: '/treinar/problemas?modo=revisao', piece: 'queen', title: 'drill.redo', help: 'drill.redo.help', note: due > 0 ? count('train.reviewDue', due) : t('train.reviewNone') },
      ],
    },
    {
      id: 'phases',
      drills: [
        { to: '/treinar/aberturas', piece: 'pawn', title: 'drill.openings', help: 'drill.openings.help' },
        { to: '/analise', state: { explore: true }, piece: 'knight', title: 'drill.explore', help: 'drill.explore.help' },
        { to: '/treinar/finais', piece: 'king', title: 'drill.endgames', help: 'drill.endgames.help' },
        { to: '/treinar/posicoes', piece: 'rook', title: 'positions.title', help: 'positions.card.help' },
      ],
    },
    { id: 'masters', drills: [{ to: '/treinar/adivinhe', piece: 'knight', title: 'drill.guess', help: 'drill.guess.help' }] },
  ];

  const row = (drill: Drill) => (
    <li key={drill.title}>
      <Link className={`treino${drill.title === 'drill.puzzles' ? ' treino--main' : ''}`} to={drill.to} state={drill.state}>
        <Piece name={drill.piece} />
        <span className="treino__texto">
          <strong>{t(drill.title)}</strong>
          <span>{t(drill.help)}</span>
        </span>
        {drill.note && <span className="mao">{drill.note}</span>}
      </Link>
    </li>
  );
  const all = groups.flatMap((group) => group.drills);

  return (
    <div className="page">
      <header className="page__header">
        <div>
          <h1 className="page__title">{t('drill.pageTitle')}</h1>
          <p className="lede">{t('drill.pageLede')}</p>
        </div>
      </header>

      <ul className="treinos__base">{BASICS.map((title) => row(all.find((drill) => drill.title === title)!))}</ul>

      <details
        className="topics"
        open={open}
        onToggle={(event) => {
          setOpen(event.currentTarget.open);
          sessionStorage.setItem(MORE_KEY, event.currentTarget.open ? '1' : '');
        }}
      >
        <summary>{t('drill.more')}</summary>
        <div className="treinos topics__body">
          {groups.map((group) => (
            <section key={group.id} className={`treinos__grupo treinos__grupo--${group.id}`}>
              <h2 className="themes__title">{t(`drill.group.${group.id}`)}</h2>
              <ul>{group.drills.filter((drill) => !BASICS.includes(drill.title)).map(row)}</ul>
            </section>
          ))}
        </div>
      </details>

      <details className="topics">
        <summary>{t('drill.topics')}</summary>
        <div className="topics__body">
          <p className="fineprint">{t('drill.topicsHelp')}</p>
          {THEME_GROUPS.map((group) => (
            <section key={group.id} className="themes">
              <h2 className="themes__title">{t(`train.group.${group.id}`)}</h2>
              {group.id === 'patterns' && <p className="fineprint">{t('train.patternsHelp')}</p>}
              <ul className={`themes__list${group.id === 'patterns' || group.id === 'tactics' ? '' : ' themes__list--short'}`}>
                {group.themes.map((theme) => (
                  <li key={theme.id}>
                    <Link className="themes__item" to={`/treinar/problemas?tema=${theme.id}`}>
                      <strong>{tx(theme.name)}</strong>
                      <span>{tx(theme.about)}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      </details>
    </div>
  );
}
