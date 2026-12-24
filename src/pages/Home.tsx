import { Link, Navigate } from 'react-router-dom';
import { useAnalysisQueue } from '../analysis/runner';
import { CourseMap } from '../components/CourseMap';
import { Dial } from '../components/Dial';
import { WeekPlanCard } from '../components/WeekPlanCard';
import { useI18n } from '../i18n';
import { EMPTY_DAY, lastDays, totalOf } from '../progress/day';
import { buildAdvice, buildTasks, currentLevel, upNext } from '../progress/plan';
import { dayKey } from '../progress/streak';
import { useProgress } from '../progress/useProgress';
import { useWeekPlan } from '../progress/week';
import { updateProfile } from '../storage/profile';

const MINUTES = [15, 30, 60];

/** Quanto leva, em minutos, cada unidade de uma tarefa. É estimativa, e a tela diz "cerca de". */
const UNIT: Record<string, number> = { reviews: 3, puzzles: 1, redone: 1, mistakes: 1.5, games: 10 };

/** Início: a planilha de hoje, o lugar no curso e o relógio do dia. */
export default function HomePage() {
  const i18n = useI18n();
  const { t, tx, count, lang } = i18n;
  const { profile, learn, puzzles, days, insights, mistakes, ready } = useProgress();
  const queue = useAnalysisQueue();
  const isNew = profile.placedLevel === null && profile.puzzle.n === 0 && ![...learn.lessons.values()].some((lesson) => lesson.done);
  // Quem acabou de chegar ainda não escolheu o nível: o plano espera por isso.
  const { plan: weekPlan, rebuild } = useWeekPlan({ profile, learn, insights, mistakes: mistakes.length }, ready && !isNew);
  if (!ready) return null;
  if (isNew && !profile.onboarded) return <Navigate to="/bem-vindo" replace />;

  const today = days.days.get(dayKey()) ?? EMPTY_DAY;
  const tasks = buildTasks({ i18n, profile, learn, today, puzzles: puzzles.records, mistakes });
  const next = tasks.find((task) => task.done < task.target);
  const lesson = upNext(profile, learn);
  const advice = buildAdvice({ i18n, insights, puzzles: puzzles.records, mistakes, learn, profile }).slice(0, 2);
  const week = lastDays(days.days, 7);
  const streakAlive = profile.streak.days > 0 && (profile.streak.last === dayKey() || profile.streak.last === dayKey(Date.now() - 86400000));
  const hour = new Date().getHours();
  const greeting = t(hour < 5 || hour >= 18 ? 'home.greeting.evening' : hour < 12 ? 'home.greeting.morning' : 'home.greeting.afternoon');
  const weekday = new Intl.DateTimeFormat(lang, { weekday: 'narrow' });

  const unit = (kind: string) => (kind === 'lessons' ? (lesson?.minutes ?? 10) : (UNIT[kind] ?? 1));
  const spent = Math.round(tasks.reduce((sum, task) => sum + task.done * unit(task.kind), 0));
  const left = Math.round(tasks.reduce((sum, task) => sum + (task.target - task.done) * unit(task.kind), 0));

  return (
    <div className="sala">
      <div className="sala__main">
        <section className="sheet">
          <h1 className="sheet__title">{!next ? t('home.sheet.done') : lesson ? t('home.sheet.title', { title: tx(lesson.title) }) : t('home.title')}</h1>
          <p className="sheet__lede">
            {profile.name ? t('home.greetingName', { greeting, name: profile.name }) : greeting}. {next ? t('home.sheet.lede', { n: spent + left }) : t('home.allDone')}
          </p>

          <ol className="rows">
            {tasks.map((task, index) => {
              const done = task.done >= task.target;
              return (
                <li key={task.kind} className="rows__item">
                  <span className="rows__number">{index + 1}.</span>
                  <span className="rows__text">
                    <strong>{task.title}</strong>
                    {!done && <span>{task.detail}</span>}
                    <span>{t(`home.why.${task.kind as 'lessons' | 'reviews' | 'puzzles' | 'redone' | 'mistakes' | 'games'}`)}</span>
                  </span>
                  <span className="rows__side">
                    {done ? (
                      <Link className="mao" to={task.to} title={t('home.more')}>
                        {task.target > 1 ? t('home.sheet.check', { n: task.done }) : t('home.sheet.checkOne')}
                      </Link>
                    ) : (
                      <>
                        <Link className={`btn${task === next ? ' btn--primary' : ''}`} to={task.to}>
                          {t(task.done > 0 ? 'home.continue' : task.kind === 'games' ? 'nav.play' : 'home.start')}
                        </Link>
                        {task.target > 1 && <span className="field__note">{t('home.sheet.of', { done: task.done, total: task.target })}</span>}
                      </>
                    )}
                  </span>
                </li>
              );
            })}
          </ol>

          <div className="sheet__foot">
            <fieldset className="field">
              <legend>{t('home.sheet.time')}</legend>
              <div className="segmented">
                {MINUTES.map((minutes) => (
                  <label key={minutes} className="segmented__option">
                    <input type="radio" name="minutes" checked={profile.minutesPerDay === minutes} onChange={() => void updateProfile({ minutesPerDay: minutes })} />
                    <span>{t('home.minutes', { n: minutes })}</span>
                  </label>
                ))}
              </div>
            </fieldset>
          </div>
          {queue.current && queue.current.total > 0 && <p className="field__note">{t('home.analyzing', { done: queue.current.done, total: queue.current.total })}</p>}
        </section>

        {!profile.onboarded && (
          <section className="sheet">
            <h2 className="themes__title">{t('onb.offer.title')}</h2>
            <p className="sheet__lede">{t('onb.offer.text')}</p>
            <div className="sheet__foot">
              <div className="actions">
                <Link className="btn" to="/bem-vindo?passeio=1">
                  {t('onb.tour')}
                </Link>
                <button type="button" className="btn btn--quiet" onClick={() => void updateProfile({ onboarded: true })}>
                  {t('onb.offer.no')}
                </button>
              </div>
            </div>
          </section>
        )}

        {advice.length > 0 && !isNew && (
          <section className="sheet">
            <h2 className="themes__title">{t('home.advice')}</h2>
            <p className="sheet__lede">{t('home.adviceHelp')}</p>
            <ul className="rows">
              {advice.map((item) => (
                <li key={item.title} className="advice__row">
                  <span className="rows__text">
                    <strong>{item.title}</strong>
                    <span>{item.detail}</span>
                  </span>
                  <Link className="btn" to={item.to}>
                    {item.action}
                  </Link>
                </li>
              ))}
            </ul>
            <div className="sheet__foot">
              <Link className="backlink" to="/evoluir">
                {t('home.adviceAll')}
              </Link>
            </div>
          </section>
        )}
      </div>

      <div className="sala__side">
        <section>
          <CourseMap learn={learn} level={currentLevel(profile, learn)} />
          <p className="map__note">{t('map.note')}</p>
        </section>
        <section className="dials" aria-label={t('home.clock')}>
          <div>
            <Dial minutes={spent} />
            <strong>{t('home.minutes', { n: spent })}</strong>
            <span>{t('home.clock.spent')}</span>
          </div>
          <div>
            <Dial minutes={left} />
            <strong>{t('home.minutes', { n: left })}</strong>
            <span>{t('home.clock.left')}</span>
          </div>
        </section>
        <section className="week">
          <div>
            <strong className="week__streak">{streakAlive ? count('home.streak', profile.streak.days) : t('home.streakNone')}</strong>
            {profile.streak.best > 1 && <span className="field__note">{t('home.streakBest', { n: profile.streak.best })}</span>}
          </div>
          <ol className="week__days" aria-label={t('home.week')}>
            {week.map((day) => (
              <li key={day.key} className={totalOf(day.log) > 0 ? 'week__day week__day--on' : 'week__day'} title={day.key}>
                {weekday.format(day.date)}
              </li>
            ))}
          </ol>
        </section>
        {weekPlan && !isNew && <WeekPlanCard plan={weekPlan} days={days.days} onRebuild={rebuild} />}
      </div>
    </div>
  );
}
