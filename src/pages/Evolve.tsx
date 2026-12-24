import { useState } from 'react';
import { Link } from 'react-router-dom';
import { fetchSiteRatings } from '../account/siteRatings';
import { Medals } from '../components/Medals';
import { Meter } from '../components/Meter';
import { MiniBoard } from '../components/MiniBoard';
import { Piece, type PieceName } from '../components/Piece';
import { Tabs } from '../components/Tabs';
import { TimingReport } from '../components/TimingReport';
import { WeekPlanCard } from '../components/WeekPlanCard';
import { useI18n, type MessageKey } from '../i18n';
import { LESSONS, LEVELS, lessonsOf } from '../learn/catalog';
import type { Skill } from '../learn/types';
import { lastDays, totalOf, type RatingSnapshot } from '../progress/day';
import { MIN_GAMES } from '../progress/diagnosis';
import { buildAdvice } from '../progress/plan';
import { streakAlive } from '../progress/streak';
import { useProgress } from '../progress/useProgress';
import { useWeekPlan } from '../progress/week';
import { updateProfile, type Rhythm } from '../storage/profile';
import { strongThemes, THEME_MIN, themeStats, weakThemes } from '../train/history';
import { findTheme } from '../train/themes';
import '../styles/treinos.css';

const SKILLS: Skill[] = ['rules', 'tactics', 'mates', 'openings', 'endgames', 'strategy', 'calculation', 'practical'];
const RHYTHMS: Rhythm[] = ['bullet', 'blitz', 'rapid', 'classical'];
const LEVEL_PIECES: PieceName[] = ['pawn', 'knight', 'bishop', 'rook', 'queen'];
const PHASES = ['open', 'mid', 'end'] as const;

/** Linha simples da evolução de um número ao longo dos dias. */
function Sparkline({ values }: { values: number[] }) {
  if (values.length < 2) return null;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = Math.max(max - min, 40);
  const points = values.map((value, i) => `${((i / (values.length - 1)) * 100).toFixed(1)},${(28 - ((value - min) / span) * 24).toFixed(1)}`).join(' ');
  return (
    <svg className="spark" viewBox="0 0 100 32" preserveAspectRatio="none" aria-hidden="true">
      <polyline points={points} fill="none" stroke="currentColor" strokeWidth="2" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

/** Evoluir, uma parte por aba: a semana, ratings, o retrato do seu jogo, o que estudar agora, o curso e as conquistas. */
export default function EvolvePage() {
  const i18n = useI18n();
  const { t, tx, count, lang } = i18n;
  const { achievements, profile, learn, puzzles, days, insights, mistakes, solved, ready } = useProgress();
  const [username, setUsername] = useState<string | null>(null);
  const [fetching, setFetching] = useState<'idle' | 'busy' | 'notfound' | 'network'>('idle');
  // Quem acabou de chegar ainda não escolheu o nível: o plano espera por isso.
  const isNew = profile.placedLevel === null && profile.puzzle.n === 0 && ![...learn.lessons.values()].some((lesson) => lesson.done);
  const { plan: weekPlan, rebuild } = useWeekPlan({ profile, learn, insights, mistakes: mistakes.length }, ready && !isNew);
  if (!ready) return null;

  const series = (pick: (snapshot: RatingSnapshot) => number | undefined) =>
    days.snapshots.map(([, snapshot]) => pick(snapshot)).filter((value): value is number => value !== undefined);
  const site = profile.siteRatings;
  const { goal } = profile;
  const current = site?.[goal.rhythm];
  const advice = buildAdvice({ i18n, insights, puzzles: puzzles.records, mistakes, learn, profile });
  // Ordenar por porcentagem elegeria "fracos" até por sorteio: só entra o que se afasta do esperado para o rating.
  const themes = themeStats(puzzles.records).filter((stat) => findTheme(stat.theme));
  const [strong, weak] = [strongThemes(themes), weakThemes(themes)];
  const measured = themes.filter((stat) => stat.seen >= THEME_MIN).length;
  const decimal = (value: number) => value.toLocaleString(lang, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const activity = lastDays(days.days, 35);
  const activeDays = activity.filter((day) => totalOf(day.log) > 0).length;
  const busiest = Math.max(1, ...activity.map((day) => totalOf(day.log)));
  const user = username ?? profile.chesscom;

  const fetchRatings = async () => {
    const name = user.trim();
    if (!name) return;
    setFetching('busy');
    try {
      const siteRatings = await fetchSiteRatings(name);
      await updateProfile({ chesscom: name, siteRatings });
      setFetching('idle');
    } catch (error) {
      setFetching((error as Error).message === 'notfound' ? 'notfound' : 'network');
    }
  };

  const themeRow = (stat: (typeof themes)[number]) => (
    <li key={stat.theme} className="bars__row">
      <Link to={`/treinar/problemas?tema=${stat.theme}`}>{tx(findTheme(stat.theme)!.name)}</Link>
      <Meter value={(stat.solved / stat.seen) * 100} label={`${stat.solved}/${stat.seen}`} />
      <span className="bars__value">
        {stat.solved}/{stat.seen}
      </span>
      <span className="field__note bars__nota">{t('evolve.themeExpected', { n: Math.round(stat.expected) })}</span>
    </li>
  );

  return (
    <div className="page page--abas">
      <header className="page__header">
        <h1 className="page__title">{t('nav.progress')}</h1>
        <div className="actions">
          <Link className="btn" to="/conta">
            {t('evolve.ranking')}
          </Link>
        </div>
      </header>

      <Tabs
        label={t('nav.progress')}
        tabs={[
          {
            id: 'week',
            label: t('evolve.tab.week'),
            content: (
              <>
              <div className="duas">
                {weekPlan && (
                  <WeekPlanCard plan={weekPlan} days={days.days} onRebuild={rebuild} />
                )}
                <div className="duas__coluna">
                  <section className="themes">
                    <h2 className="themes__title">{t('evolve.habit')}</h2>
                    <p className="sequencia">
                      <strong>{streakAlive(profile.streak) ? count('home.streak', profile.streak.days) : t('home.streakNone')}</strong> <span className="field__note">{t('home.streakBest', { n: profile.streak.best })}</span>
                    </p>
                    <ol className="heat" aria-label={t('evolve.activity')}>
                      {activity.map((day) => {
                        const total = totalOf(day.log);
                        const [year, month, date] = day.key.split('-').map(Number);
                        const label = `${new Date(year, month - 1, date).toLocaleDateString(lang, { day: 'numeric', month: 'long' })}: ${count('evolve.dayCount', total)}`;
                        return (
                          <li key={day.key} title={label} style={{ opacity: total === 0 ? undefined : 0.45 + 0.55 * (total / busiest) }} className={total > 0 ? 'heat__on' : undefined}>
                            <span className="visually-hidden">{label}</span>
                            {/* o dia de treino também tem número: não depende só da cor */}
                            {total > 0 && <span aria-hidden="true">{date}</span>}
                          </li>
                        );
                      })}
                    </ol>
                    <p className="fineprint">
                      {t('evolve.activity')}. {activeDays > 0 && t('evolve.activeDays', { n: activeDays })}
                    </p>
                  </section>
                  {advice.length > 0 && (
                    <section className="themes">
                      <h2 className="themes__title">{t('home.advice')}</h2>
                      <ul className="advice">
                        {advice.map((item) => (
                          <li key={item.title} className="advice__item">
                            <span className="session__text">
                              <strong>{item.title}</strong>
                              <span>{item.detail}</span>
                            </span>
                            <Link className="btn" to={item.to}>
                              {item.action}
                            </Link>
                          </li>
                        ))}
                      </ul>
                    </section>
                  )}
                </div>
              </div>
              </>
            ),
          },
          {
            id: 'ratings',
            label: t('evolve.tab.ratings'),
            content: (
              <>
              <section className="themes">
                <h2 className="themes__title">{t('evolve.ratings')}</h2>
                <div className="stats">
                  {current !== undefined && (
                    <div className="stat stat--goal stat--telha-1">
                      <Piece name="king" />
                      <span className="today__label">{t('evolve.goal', { n: goal.rating, rhythm: t(`time.${goal.rhythm}`) })}</span>
                      <strong>{current}</strong>
                      <Meter value={(current / goal.rating) * 100} label={`${current}/${goal.rating}`} />
                      <span>{current >= goal.rating ? t('evolve.goalReached') : t('evolve.goalLeft', { n: goal.rating - current })}</span>
                      {goal.rhythm === 'blitz' && <Sparkline values={series((snapshot) => snapshot.site)} />}
                    </div>
                  )}
                  <div className={current === undefined ? 'stat stat--telha-1' : 'stat'}>
                    <Piece name="queen" />
                    <span className="today__label">{t('evolve.puzzles')}</span>
                    <strong>{profile.puzzle.r}</strong>
                    <span>{count('train.solvedCount', solved)}</span>
                    <Sparkline values={series((snapshot) => snapshot.puzzle)} />
                  </div>
                  {RHYTHMS.filter((rhythm) => profile.bots[rhythm].n > 0 || rhythm === 'blitz').map((rhythm) => (
                    <div key={rhythm} className="stat">
                      <Piece name="knight" />
                      <span className="today__label">{t('evolve.bots', { rhythm: t(`time.${rhythm}`) })}</span>
                      <strong>{profile.bots[rhythm].n > 0 ? profile.bots[rhythm].r : '–'}</strong>
                      <span>{profile.bots[rhythm].n > 0 ? count('evolve.gamesCount', profile.bots[rhythm].n) : t('evolve.noGames')}</span>
                      <Sparkline values={series((snapshot) => snapshot[rhythm])} />
                    </div>
                  ))}
                  {(['bullet', 'blitz', 'rapid'] as const).map(
                    (rhythm) =>
                      rhythm !== goal.rhythm &&
                      site?.[rhythm] !== undefined && (
                        <div key={`site-${rhythm}`} className="stat">
                          <Piece name="rook" />
                          <span className="today__label">{t('evolve.site', { rhythm: t(`time.${rhythm}`) })}</span>
                          <strong>{site[rhythm]}</strong>
                        </div>
                      ),
                  )}
                </div>

                <form
                  className="account"
                  onSubmit={(event) => {
                    event.preventDefault();
                    void fetchRatings();
                  }}
                >
                  <label htmlFor="chesscom-user">
                    <strong>{t('evolve.account')}</strong>
                    <span className="field__note">{t('evolve.accountHelp')}</span>
                  </label>
                  <div className="account__row">
                    <input
                      id="chesscom-user"
                      className="input"
                      value={user}
                      placeholder={t('evolve.username')}
                      autoComplete="off"
                      spellCheck={false}
                      onChange={(event) => setUsername(event.target.value)}
                    />
                    <button type="submit" className="btn" disabled={fetching === 'busy' || !user.trim()}>
                      {t(fetching === 'busy' ? 'evolve.refreshing' : 'evolve.refresh')}
                    </button>
                  </div>
                  {(fetching === 'notfound' || fetching === 'network') && (
                    <p className="notice notice--error" role="alert">
                      {t(fetching === 'notfound' ? 'evolve.notFound' : 'evolve.network')}
                    </p>
                  )}
                  {site && fetching === 'idle' && <p className="fineprint">{t('evolve.updated', { date: new Date(site.at).toLocaleDateString(lang) })}</p>}
                </form>
              </section>
              </>
            ),
          },
          {
            id: 'game',
            label: t('evolve.game'),
            content: (
              <>
              <section className="themes">
                <h2 className="themes__title">{t('evolve.game')}</h2>
                {!insights || insights.analyzed === 0 ? (
                  <p className="field__note">{t('evolve.gameEmpty')}</p>
                ) : (
                  <>
                    <p className="fineprint">
                      {count('evolve.gameHelp', insights.analyzed)} {insights.analyzed < MIN_GAMES && t('evolve.gameEarly', { n: MIN_GAMES })}
                    </p>
                    <div className="report">
                      <div>
                        <h3 className="report__title">{t('review.accuracy')}</h3>
                        <p className="report__big">{decimal(insights.accuracy!)}%</p>
                        <ul className="bars">
                          {PHASES.map((phase) => (
                            <li key={phase} className="bars__row">
                              <span>{t(`evolve.phase.${phase}`)}</span>
                              <Meter value={insights.phases[phase].accuracy ?? 0} label={`${Math.round(insights.phases[phase].accuracy ?? 0)}%`} />
                              <span className="bars__value">{insights.phases[phase].accuracy === null ? '–' : `${Math.round(insights.phases[phase].accuracy!)}%`}</span>
                            </li>
                          ))}
                        </ul>
                        <Sparkline values={insights.trend.slice(-40).map((point) => point.accuracy)} />
                        <p className="fineprint">{t('evolve.trend')}</p>
                      </div>
                      <div>
                        <h3 className="report__title">{t('evolve.perGame')}</h3>
                        <p className="report__counts">
                          <span className="tag tag--blunder">{decimal(insights.perGame.blunder)}</span> {t('evolve.blunders')}
                          <span className="tag tag--mistake">{decimal(insights.perGame.mistake)}</span> {t('evolve.mistakes')}
                          <span className="tag tag--inaccuracy">{decimal(insights.perGame.inaccuracy)}</span> {t('evolve.inaccuracies')}
                        </p>
                        <h3 className="report__title">{t('evolve.errorPhases')}</h3>
                        <ul className="bars">
                          {PHASES.map((phase) => (
                            <li key={phase} className="bars__row">
                              <span>{t(`evolve.phase.${phase}`)}</span>
                              <Meter value={insights.errorPhases[phase] * 100} label={`${Math.round(insights.errorPhases[phase] * 100)}%`} />
                              <span className="bars__value">{Math.round(insights.errorPhases[phase] * 100)}%</span>
                            </li>
                          ))}
                        </ul>
                        <h3 className="report__title">{t('evolve.results')}</h3>
                        <div className="vde" aria-hidden="true">
                          {(['win', 'draw', 'loss'] as const).map((key) => insights.results[key] > 0 && <span key={key} className={`vde__${key}`} style={{ flexGrow: insights.results[key] }} />)}
                        </div>
                        <p>{t('evolve.results.detail', insights.results)}</p>
                      </div>
                    </div>
                    {insights.openings.length > 0 && (
                      <section className="themes">
                        <h3 className="report__title">{t('evolve.openings')}</h3>
                        <ul className="cartas">
                          {insights.openings.slice(0, 6).map((opening) => (
                            <li key={opening.name.en + opening.color} className="carta">
                              <MiniBoard fen={opening.fen} orientation={opening.color} />
                              <span className="carta__texto">
                                <strong>{tx(opening.name)}</strong>
                                <span>
                                  {t(opening.color === 'w' ? 'openings.asWhite' : 'openings.asBlack')}, {count('evolve.gamesCount', opening.games)}
                                </span>
                                <Meter value={opening.score * 100} label={`${Math.round(opening.score * 100)}%`} />
                                <span>{t('evolve.openings.points', { n: Math.round(opening.score * 100) })}</span>
                              </span>
                            </li>
                          ))}
                        </ul>
                      </section>
                    )}
                  </>
                )}
              </section>

              <section className="themes">
                <h2 className="themes__title">{t('timing.title')}</h2>
                <TimingReport timing={insights?.timing ?? {}} />
              </section>
              </>
            ),
          },
          {
            id: 'course',
            label: t('evolve.course'),
            content: (
              <>
              <section className="themes">
                <h2 className="themes__title">{t('evolve.course')}</h2>
                <div className="report">
                  <ul className="bars">
                    {LEVELS.map((level) => {
                      const lessons = lessonsOf(level);
                      const done = lessons.filter((lesson) => learn.lessons.get(lesson.id)?.done).length;
                      return (
                        <li key={level} className="bars__row">
                          <Link className="bars__nivel" to={`/aprender?nivel=${level}`}>
                            <Piece name={LEVEL_PIECES[level]} /> {t(`learn.level.${level}.name` as MessageKey)}
                          </Link>
                          <Meter value={lessons.length ? (done / lessons.length) * 100 : 0} label={`${done}/${lessons.length}`} />
                          <span className="bars__value">
                            {done}/{lessons.length}
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                  <div>
                    <h3 className="report__title">{t('evolve.skills')}</h3>
                    <ul className="bars">
                      {SKILLS.map((skill) => {
                        const lessons = LESSONS.filter((lesson) => lesson.skill === skill);
                        if (lessons.length === 0) return null;
                        const done = lessons.filter((lesson) => learn.lessons.get(lesson.id)?.done).length;
                        return (
                          <li key={skill} className="bars__row">
                            <span>{t(`evolve.skill.${skill}`)}</span>
                            <Meter value={(done / lessons.length) * 100} label={`${done}/${lessons.length}`} />
                            <span className="bars__value">
                              {done}/{lessons.length}
                            </span>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                </div>
              </section>

              <section className="themes">
                <h2 className="themes__title">{t('evolve.themes')}</h2>
                {themes.length === 0 ? (
                  <p className="field__note">{t('evolve.themesEmpty')}</p>
                ) : (
                  <>
                    <p className="fineprint">{t('evolve.themesHelp', { n: THEME_MIN })}</p>
                    {strong.length + weak.length === 0 && <p className="field__note">{t(measured < 3 ? 'evolve.themesEarly' : 'evolve.themesEven')}</p>}
                    <div className="report">
                      {strong.length > 0 && (
                        <div>
                          <h3 className="report__title">{t('evolve.themesBest')}</h3>
                          <ul className="bars">{strong.slice(0, 5).map(themeRow)}</ul>
                        </div>
                      )}
                      {weak.length > 0 && (
                        <div>
                          <h3 className="report__title">{t('evolve.themesWorst')}</h3>
                          <ul className="bars">{weak.slice(0, 5).map(themeRow)}</ul>
                        </div>
                      )}
                    </div>
                  </>
                )}
              </section>
              </>
            ),
          },
          {
            id: 'achievements',
            label: t('evolve.achievements'),
            content: <Medals input={achievements} />,
          },
        ]}
      />
    </div>
  );
}
