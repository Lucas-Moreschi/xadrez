import { useEffect } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { LevelSquares } from '../components/CourseMap';
import { LEVELS, lessonsOf } from '../learn/catalog';
import { dueReviews, useLearnState } from '../learn/progress';
import { useI18n } from '../i18n';
import { currentLevel, upNext } from '../progress/plan';
import { useProfile } from '../storage/profile';

export default function LearnPage() {
  const { t, tx, count } = useI18n();
  const profile = useProfile();
  const learn = useLearnState();
  const due = dueReviews(learn);
  const level = currentLevel(profile, learn);
  const next = upNext(profile, learn);
  const [params] = useSearchParams();
  const asked = params.get('nivel');
  useEffect(() => {
    if (asked && learn.loaded) document.getElementById(`nivel-${asked}`)?.scrollIntoView({ block: 'start' });
  }, [asked, learn.loaded]);
  const nothingDone = learn.loaded && ![...learn.lessons.values()].some((p) => p.done);

  return (
    <div className="page">
      <header className="page__header">
        <h1 className="page__title">{t('learn.pageTitle')}</h1>
      </header>
      <p className="lede">{t('learn.pageLede')}</p>

      {learn.loaded && (
        <div className="today">
          {next && (
            <Link className="today__card today__card--main" to={`/aprender/${next.id}`}>
              <span className="today__label">{t(nothingDone ? 'learn.startHere' : 'learn.upNext')}</span>
              <strong>{tx(next.title)}</strong>
              <span>
                {t(`learn.level.${next.level}.name`)}, {t('learn.minutes', { n: next.minutes })}
              </span>
            </Link>
          )}
          {due.length > 0 && (
            <Link className="today__card" to={`/aprender/${due[0]}?modo=prova`}>
              <span className="today__label">{t('learn.reviews')}</span>
              <strong>{count('learn.reviewsDue', due.length)}</strong>
              <span>{t('learn.reviewsHelp')}</span>
            </Link>
          )}
          {profile.placedLevel === null && (
            <Link className="today__card" to="/aprender/nivelamento">
              <span className="today__label">{t('learn.placement')}</span>
              <strong>{t('learn.placementTitle')}</strong>
              <span>{t('learn.placementHelp')}</span>
            </Link>
          )}
        </div>
      )}

      {LEVELS.map((value) => {
        const lessons = lessonsOf(value);
        if (lessons.length === 0) return null;
        const done = lessons.filter((lesson) => learn.lessons.get(lesson.id)?.done).length;
        return (
          <details key={value} id={`nivel-${value}`} className="level" open={asked ? String(value) === asked : value === level}>
            <summary className="level__head">
              <span className="level__number">{value}</span>
              <span className="level__name">
                <strong>{t(`learn.level.${value}.name`)}</strong>
                <span>{t(`learn.level.${value}.goal`)}</span>
              </span>
              <span className="level__count">
                {t('map.count', { done, total: lessons.length })}
              </span>
              <span className="level__squares">
                <LevelSquares level={value} done={done} total={lessons.length} here={value === level} />
              </span>
            </summary>
            <ol className="lessons">
              {lessons.map((lesson) => {
                const progress = learn.lessons.get(lesson.id);
                const isDue = due.includes(lesson.id);
                return (
                  <li key={lesson.id}>
                    <Link className={`lessons__item${progress?.done ? ' lessons__item--done' : ''}`} to={`/aprender/${lesson.id}`}>
                      <span className="lessons__mark" aria-hidden="true">
                        {progress?.done ? '✓' : lesson.order}
                      </span>
                      <span className="lessons__title">
                        <strong>{tx(lesson.title)}</strong>
                        <span>{tx(lesson.summary)}</span>
                      </span>
                      <span className="lessons__meta">
                        {isDue ? <span className="tag tag--inaccuracy">{t('learn.reviewTag')}</span> : t('learn.minutes', { n: lesson.minutes })}
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ol>
          </details>
        );
      })}
    </div>
  );
}
