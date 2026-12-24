import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { STRETCH } from '../components/CoursePath';
import { Loading } from '../components/Loading';
import { Piece, type PieceName } from '../components/Piece';
import { LEVELS, lessonsOf } from '../learn/catalog';
import { dueReviews, useLearnState } from '../learn/progress';
import { useI18n } from '../i18n';
import { currentLevel, upNext } from '../progress/plan';
import { useProfile } from '../storage/profile';

const LEVEL_PIECE: PieceName[] = ['pawn', 'knight', 'bishop', 'rook', 'queen'];

/** Aprender: um nível e um trecho de oito lições por vez, abrindo onde a pessoa está. */
export default function LearnPage() {
  const { t, tx, count } = useI18n();
  const profile = useProfile();
  const learn = useLearnState();
  const [params, setParams] = useSearchParams();
  const [picked, setPicked] = useState<{ level: number; stretch: number } | null>(null);
  if (!learn.loaded) return <Loading />;

  const isDone = (id: string) => Boolean(learn.lessons.get(id)?.done);
  const due = dueReviews(learn);
  const next = upNext(profile, learn);
  const nothingDone = ![...learn.lessons.values()].some((p) => p.done);

  const asked = Number(params.get('nivel') ?? NaN);
  const level = LEVELS.find((value) => value === asked) ?? next?.level ?? currentLevel(profile, learn);
  const lessons = lessonsOf(level);
  const total = Math.max(1, Math.ceil(lessons.length / STRETCH));
  // O trecho da próxima lição; em outro nível, o primeiro com algo por fazer.
  const open = lessons.findIndex((lesson) => (next?.level === level ? lesson.id === next.id : !isDone(lesson.id)));
  const stretch = picked?.level === level ? picked.stretch : Math.floor(Math.max(0, open) / STRETCH);
  const shown = lessons.slice(stretch * STRETCH, (stretch + 1) * STRETCH);

  return (
    <div className="page page--curso">
      <header className="page__header">
        <div>
          <h1 className="page__title">{t('learn.pageTitle')}</h1>
          <p className="lede">{t('learn.pageLede')}</p>
        </div>
      </header>

      <div className="agora">
        {next && (
          <Link className="agora__item agora__item--main" to={`/aprender/${next.id}`}>
            <span>{t(nothingDone ? 'learn.startHere' : 'learn.upNext')}</span>
            <strong>{tx(next.title)}</strong>
            <em>{t('learn.minutes', { n: next.minutes })}</em>
          </Link>
        )}
        {due.length > 0 && (
          <Link className="agora__item" to={`/aprender/${due[0]}?modo=prova`}>
            <span>{t('learn.reviews')}</span>
            <strong>{count('learn.reviewsDue', due.length)}</strong>
            <span>{t('learn.reviewsHelp')}</span>
          </Link>
        )}
        {(profile.placedLevel === null || nothingDone) && (
          <Link className="agora__item" to="/aprender/nivelamento">
            <span>{t('learn.placement')}</span>
            <strong>{t('learn.placementTitle')}</strong>
            <span>{t('learn.placementHelp')}</span>
          </Link>
        )}
      </div>

      <nav className="niveis" aria-label={t('path.levels')}>
        {LEVELS.map((value) => {
          const all = lessonsOf(value);
          const done = all.filter((lesson) => isDone(lesson.id)).length;
          return (
            <button key={value} type="button" className="niveis__nivel" aria-pressed={value === level} onClick={() => setParams({ nivel: String(value) }, { replace: true })}>
              <Piece name={LEVEL_PIECE[value]} />
              <strong>{t(`map.level.${value}`)}</strong>
              <span>
                {done}/{all.length}
              </span>
            </button>
          );
        })}
      </nav>

      <p className="niveis__meta">{t(`learn.level.${level as (typeof LEVELS)[number]}.goal`)}</p>

      <div className="trechos" role="group" aria-label={t('path.pick')}>
        {Array.from({ length: total }, (_, i) => {
          const part = lessons.slice(i * STRETCH, (i + 1) * STRETCH);
          const full = part.every((lesson) => isDone(lesson.id));
          return (
            <button key={i} type="button" className="trechos__trecho" aria-pressed={i === stretch} onClick={() => setPicked({ level, stretch: i })}>
              {t('path.stretchShort', { n: i + 1 })}
              {full && ' ✓'}
            </button>
          );
        })}
      </div>

      <ol key={`${level}:${stretch}`} className="lessons">
        {shown.map((lesson) => {
          const done = isDone(lesson.id);
          return (
            <li key={lesson.id}>
              <Link className={`lessons__item${done ? ' lessons__item--done' : ''}${lesson === next ? ' lessons__item--here' : ''}`} to={`/aprender/${lesson.id}`}>
                <span className="lessons__mark" aria-hidden="true">
                  {done ? '✓' : lesson.order}
                </span>
                <span className="lessons__title">
                  <strong>{tx(lesson.title)}</strong>
                  <span>{tx(lesson.summary)}</span>
                </span>
                <span className="lessons__meta">{due.includes(lesson.id) ? <span className="tag tag--inaccuracy">{t('learn.reviewTag')}</span> : t('learn.minutes', { n: lesson.minutes })}</span>
              </Link>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
