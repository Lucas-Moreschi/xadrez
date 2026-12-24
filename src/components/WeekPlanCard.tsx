import { Link } from 'react-router-dom';
import { useI18n } from '../i18n';
import type { DayLog } from '../progress/day';
import { STUDY_DAYS, weekProgress, type GoalKind, type WeekPlan } from '../progress/week';
import { Meter } from './Meter';
import { Piece, type PieceName } from './Piece';

const TO: Record<GoalKind, string> = {
  lessons: '/aprender',
  games: '/jogar',
  puzzles: '/treinar/problemas',
  mistakes: '/treinar/erros',
  drills: '/treinar/solto',
  endgames: '/treinar/finais',
  openings: '/treinar/aberturas',
};

/** As mesmas peças que marcam cada treino na tela Treinar. */
const PIECE: Record<GoalKind, PieceName> = { lessons: 'pawn', games: 'rook', puzzles: 'queen', mistakes: 'king', drills: 'bishop', endgames: 'king', openings: 'pawn' };

/** As metas de segunda a domingo e quanto já foi feito. */
export function WeekPlanCard({ plan, days, onRebuild }: { plan: WeekPlan; days: ReadonlyMap<string, DayLog>; onRebuild: () => void }) {
  const { t } = useI18n();
  const progress = weekProgress(plan, days);
  return (
    <section className="week">
      <div>
        <h2 className="week__streak">{t('week.title')}</h2>
        <span className="field__note">{t('week.about', { level: plan.level, days: STUDY_DAYS, minutes: plan.minutes })}</span>
      </div>
      <ul className="week__goals">
        {progress.goals.map((goal) => (
          <li key={goal.kind} className={goal.done >= goal.target ? 'week__feita' : undefined}>
            <Piece name={PIECE[goal.kind]} />
            <span className="week__goal">
              <Link to={TO[goal.kind]}>{t(`week.goal.${goal.kind}`)}</Link>
              <span className="session__count">
                {goal.done >= goal.target && <span aria-hidden="true">✓ </span>}
                {goal.done}/{goal.target}
              </span>
            </span>
            <Meter value={(goal.done / goal.target) * 100} label={`${goal.done}/${goal.target}`} />
            {goal.reason && <span className="field__note">{t(`week.reason.${goal.reason}`)}</span>}
          </li>
        ))}
      </ul>
      <p>{progress.ratio >= 1 ? t('week.complete') : t('week.progress', { percent: Math.floor(progress.ratio * 100), n: progress.studied, days: STUDY_DAYS })}</p>
      <button type="button" className="backlink linklike" title={t('week.rebuildHelp')} onClick={onRebuild}>
        {t('week.rebuild')}
      </button>
    </section>
  );
}
