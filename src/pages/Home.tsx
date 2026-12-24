import { Link, Navigate, useNavigate } from 'react-router-dom';
import { useNewGames } from '../analysis/autoImport';
import { useAnalysisQueue } from '../analysis/runner';
import { CoursePath } from '../components/CoursePath';
import { EnterZone } from '../components/EnterZone';
import { Mesa } from '../components/Mesa';
import { useI18n } from '../i18n';
import { findLesson } from '../learn/catalog';
import { lessonScene, SHOWCASE } from '../learn/firstBoard';
import { dueReviews } from '../learn/progress';
import { EMPTY_DAY } from '../progress/day';
import { buildTasks, upNext, type Task } from '../progress/plan';
import { dayKey } from '../progress/streak';
import { useProgress } from '../progress/useProgress';
import { updateProfile } from '../storage/profile';

const MINUTES = [15, 30, 60];

/** Quanto leva, em minutos, cada unidade de uma tarefa. É estimativa, e a tela diz "cerca de". */
const UNIT: Record<string, number> = { reviews: 3, puzzles: 1, redone: 1, mistakes: 1.5, games: 10 };

/** Início: uma mesa só, sem rolar. O que fazer agora, a lista de hoje e o lugar no curso. */
export default function HomePage() {
  const i18n = useI18n();
  const { t, tx, count } = i18n;
  const navigate = useNavigate();
  const { profile, learn, puzzles, days, mistakes, ready } = useProgress();
  const queue = useAnalysisQueue();
  const arrived = useNewGames();
  const isNew = profile.placedLevel === null && profile.puzzle.n === 0 && ![...learn.lessons.values()].some((lesson) => lesson.done);
  if (!ready) return null;
  if (isNew && !profile.onboarded) return <Navigate to="/bem-vindo" replace />;

  const today = days.days.get(dayKey()) ?? EMPTY_DAY;
  const tasks = buildTasks({ i18n, profile, learn, today, puzzles: puzzles.records, mistakes });
  const next = tasks.find((task) => task.done < task.target);
  const lesson = upNext(profile, learn);
  const streakAlive = profile.streak.days > 0 && (profile.streak.last === dayKey() || profile.streak.last === dayKey(Date.now() - 86400000));
  const hour = new Date().getHours();
  const greeting = t(hour < 5 || hour >= 18 ? 'home.greeting.evening' : hour < 12 ? 'home.greeting.morning' : 'home.greeting.afternoon');

  const unit = (kind: string) => (kind === 'lessons' ? (lesson?.minutes ?? 10) : (UNIT[kind] ?? 1));
  const left = Math.round(tasks.reduce((sum, task) => sum + (task.target - task.done) * unit(task.kind), 0));

  // O título, o tabuleiro e o botão vermelho falam sempre da mesma coisa: a primeira tarefa em aberto.
  const isLesson = lesson !== undefined && (!next || next.kind === 'lessons');
  const reviewed = next?.kind === 'reviews' ? findLesson(dueReviews(learn)[0]) : undefined;
  const scene = isLesson ? lessonScene(lesson, 'steps') : reviewed ? lessonScene(reviewed, 'test') : { fen: SHOWCASE, orientation: 'w' as const };
  const hello = profile.name ? t('home.greetingName', { greeting, name: profile.name }) : greeting;
  // Vindo daqui, a lição abre direto na aula; a tela de apresentação fica para quem chega pela lista.
  const open = (task: Task) => navigate(task.to, { state: task.kind === 'lessons' ? { start: true } : undefined });
  const start = () => (next ? open(next) : lesson ? navigate(`/aprender/${lesson.id}`, { state: { start: true } }) : navigate('/treinar'));

  return (
    <div className="cena cena--inicio">
      <EnterZone className="cena__texto">
        <h1 className="cena__titulo">{isLesson && next ? tx(lesson.title) : next ? next.title : t('home.sheet.done')}</h1>
        <p className="cena__lede">
          {hello}. {isLesson && next ? t('home.nextLesson', { n: lesson.minutes }) : next ? t('home.nextTask') : t('home.allDone')}
        </p>
        <div className="cena__acoes">
          <button type="button" className="btn btn--primary btn--large" onClick={start}>
            {!next ? t('home.more') : next.done > 0 ? t('home.continue') : isLesson ? t('learn.start') : t('home.start')}
          </button>
        </div>
      </EnterZone>

      <Mesa key={scene.fen} fen={scene.fen} orientation={scene.orientation} onOpen={start} />

      <section className="planilha">
        <header className="planilha__topo">
          <h2>{t('home.today')}</h2>
          {next && <span>{t('home.left', { n: left })}</span>}
        </header>
        <ol>
          {tasks.map((task) => {
            const done = task.done >= task.target;
            return (
              <li key={task.kind}>
                <Link
                  to={task.to}
                  state={task.kind === 'lessons' ? { start: true } : undefined}
                  className={`planilha__linha${task === next ? ' planilha__linha--agora' : ''}`}
                  title={t(`home.why.${task.kind as 'lessons' | 'reviews' | 'puzzles' | 'redone' | 'mistakes' | 'games'}`)}
                >
                  <strong>{task.title}</strong>
                  <span>{task.detail}</span>
                  <em className={done ? 'mao mao--feito' : 'mao'}>
                    {done
                      ? task.target > 1
                        ? t('home.sheet.check', { n: task.done })
                        : t('home.sheet.checkOne')
                      : task.target > 1
                        ? `${task.done}/${task.target}`
                        : t('home.minutes', { n: Math.ceil(unit(task.kind)) })}
                  </em>
                </Link>
              </li>
            );
          })}
        </ol>
        <fieldset className="planilha__pe" title={t('home.sheet.time')}>
          <legend>{t('home.time')}</legend>
          <div className="segmented">
            {MINUTES.map((minutes) => (
              <label key={minutes} className="segmented__option">
                <input type="radio" name="minutes" checked={profile.minutesPerDay === minutes} onChange={() => void updateProfile({ minutesPerDay: minutes })} />
                <span>{t('home.minutes', { n: minutes })}</span>
              </label>
            ))}
          </div>
        </fieldset>
        {queue.current && queue.current.total > 0 && <p className="field__note">{t('home.analyzing', { done: queue.current.done, total: queue.current.total })}</p>}
      </section>

      <div className="cena__pe">
        <CoursePath profile={profile} learn={learn} />
        <p className="cena__nota">
          {streakAlive ? count('home.streak', profile.streak.days) : t('home.streakNone')} <Link to="/evoluir">{t('home.weekPlan')}</Link>
        </p>
      </div>

      {arrived.fresh.length > 0 && (
        <section className="cena__aviso" role="status">
          <p>
            <strong>{count('import.fresh', arrived.fresh.length)}</strong>
          </p>
          <div className="actions">
            <Link className="btn" to="/partidas" onClick={arrived.seen}>
              {t('import.freshSee')}
            </Link>
            <button type="button" className="btn btn--quiet" onClick={arrived.seen}>
              {t('import.freshHide')}
            </button>
          </div>
        </section>
      )}

      {!profile.onboarded && (
        <section className="cena__aviso">
          <p>
            <strong>{t('onb.offer.title')}</strong> {t('onb.offer.text')}
          </p>
          <div className="actions">
            <Link className="btn" to="/bem-vindo?passeio=1">
              {t('onb.tour')}
            </Link>
            <button type="button" className="btn btn--quiet" onClick={() => void updateProfile({ onboarded: true })}>
              {t('onb.offer.no')}
            </button>
          </div>
        </section>
      )}
    </div>
  );
}
