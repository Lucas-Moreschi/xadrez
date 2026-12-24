import { Link, Navigate, useNavigate } from 'react-router-dom';
import { useNewGames } from '../analysis/autoImport';
import { useAnalysisQueue } from '../analysis/runner';
import { CoursePath } from '../components/CoursePath';
import { EnterZone } from '../components/EnterZone';
import { Mesa } from '../components/Mesa';
import { useI18n } from '../i18n';
import { Loading } from '../components/Loading';
import { findLesson, lessonsOf } from '../learn/catalog';
import { sceneOf, SHOWCASE, testOf } from '../learn/firstBoard';
import { halfway } from '../learn/parked';
import { dueReviews } from '../learn/progress';
import { useLesson } from '../learn/useLesson';
import { buildTasks, learningMoves, upNext, type Task } from '../progress/plan';
import { dayKey } from '../progress/streak';
import { useProgress } from '../progress/useProgress';
import { useWeekPlan } from '../progress/week';
import { updateProfile } from '../storage/profile';

const MINUTES = [15, 30, 60];
const EMPTY = '8/8/8/8/8/8/8/8 w';

/** Com as regras todas vistas (até a promoção), já dá para jogar uma partida inteira. */
const RULES_LESSONS = lessonsOf(0).filter((lesson) => lesson.order <= 12);

/** Início: uma mesa só, sem rolar. O que fazer agora, a lista de hoje e o lugar no curso. */
export default function HomePage() {
  const i18n = useI18n();
  const { t, tx, count } = i18n;
  const navigate = useNavigate();
  const { profile, learn, puzzles, days, insights, mistakes, games, ready } = useProgress();
  const queue = useAnalysisQueue();
  const arrived = useNewGames();
  const isNew = (profile.placedLevel === null || profile.placedLevel === 0) && profile.puzzle.n === 0 && ![...learn.lessons.values()].some((lesson) => lesson.done);

  const { plan: week } = useWeekPlan({ profile, learn, insights, mistakes: mistakes.length }, ready && !isNew);
  const tasks = ready ? buildTasks({ i18n, profile, learn, days: days.days, week, puzzles: puzzles.records, mistakes: mistakes.length }) : [];
  const next = tasks.find((task) => task.done < task.target);
  const lesson = ready ? upNext(profile, learn) : undefined;
  // O título, o tabuleiro e o botão vermelho falam sempre da mesma coisa: a primeira tarefa em aberto.
  const isLesson = lesson !== undefined && (!next || next.kind === 'lessons');
  const reviewed = next?.kind === 'reviews' ? findLesson(dueReviews(learn)[0]) : undefined;
  // Baixa já a lição que o botão vai abrir: a mesa mostra a posição dela, e ela abre na hora.
  const { lesson: content, failed } = useLesson(isLesson ? lesson.id : reviewed?.id);
  if (!ready) return <Loading />;
  if (isNew && !profile.onboarded) return <Navigate to="/bem-vindo" replace />;

  const streakAlive = profile.streak.days > 0 && (profile.streak.last === dayKey() || profile.streak.last === dayKey(Date.now() - 86400000));
  const hour = new Date().getHours();
  const greeting = t(hour < 5 || hour >= 18 ? 'home.greeting.evening' : hour < 12 ? 'home.greeting.morning' : 'home.greeting.afternoon');

  const left = Math.round(tasks.reduce((sum, task) => sum + (task.target - task.done) * task.minutes, 0));

  const waiting = (isLesson || reviewed !== undefined) && !failed;
  const scene = !content
    ? { fen: waiting ? EMPTY : SHOWCASE, orientation: 'w' as const }
    : isLesson
      ? sceneOf(content.steps, `aula:${content.id}`)
      : sceneOf(testOf(content, learn.lessons.get(content.id)).steps, `prova:${content.id}`);
  // Uma aula ou prova deixada no meio: o botão diz isso, e se for outra lição ela ganha um atalho.
  const half = halfway();
  const paused = half && findLesson(half.lesson);
  const resumes = isLesson && half?.part === 'aula' && half.lesson === lesson.id;
  // Sabe as regras e ainda não jogou nenhuma partida: é a hora da primeira, com ajuda.
  const played = games === null || games.some((game) => game.userColor);
  const firstGame = !played && next?.kind !== 'games' && profile.placedLevel === 0 && !learningMoves(profile, learn) && (profile.knowsRules || RULES_LESSONS.every((item) => learn.lessons.get(item.id)?.done));
  const hello = profile.name ? t('home.greetingName', { greeting, name: profile.name }) : greeting;
  // Vindo daqui, a lição abre direto na aula; a tela de apresentação fica para quem chega pela lista.
  const open = (task: Task) => navigate(task.to, { state: task.kind === 'lessons' ? { start: true } : undefined });
  const start = () => (next ? open(next) : lesson ? navigate(`/aprender/${lesson.id}`, { state: { start: true } }) : navigate('/treinar'));

  return (
    <div className="cena cena--inicio">
      <EnterZone className="cena__texto">
        <h1 className="cena__titulo">{isLesson && next ? tx(lesson.title) : next ? next.title : t('home.sheet.done')}</h1>
        <p className="cena__lede">
          {hello}. {resumes ? t('home.resume', { n: half.index + 1, total: half.total }) : isLesson && next ? t('home.nextLesson', { n: lesson.minutes }) : next ? t('home.nextTask') : t('home.allDone')}
        </p>
        <div className="cena__acoes">
          <button type="button" className="btn btn--primary btn--large" onClick={start}>
            {resumes ? t('home.resumeLesson') : !next ? t('home.more') : next.done > 0 ? t('home.continue') : isLesson ? t('learn.start') : t('home.start')}
          </button>
          {half && paused && !resumes && (
            <Link className="btn" to={`/aprender/${paused.id}${half.part === 'prova' ? '?modo=prova' : ''}`} state={{ start: true }}>
              {t(half.part === 'aula' ? 'home.resumeOther' : 'home.resumeTest', { title: tx(paused.title) })}
            </Link>
          )}
          {isNew && profile.placedLevel === 0 && (
            <Link className="btn" to="/aprender/nivelamento">
              {t('home.knowHow')}
            </Link>
          )}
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
                >
                  <strong>{task.title}</strong>
                  <span>{task.detail}</span>
                  {task === next && <small>{task.why}</small>}
                  <em className={done ? 'mao mao--feito' : 'mao'}>
                    {done
                      ? task.target > 1
                        ? t('home.sheet.check', { n: task.done })
                        : t('home.sheet.checkOne')
                      : task.target > 1
                        ? `${task.done}/${task.target}`
                        : t('home.minutes', { n: Math.ceil(task.minutes) })}
                  </em>
                </Link>
              </li>
            );
          })}
        </ol>
        <fieldset className="planilha__pe">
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

      {firstGame && (
        <section className="cena__aviso">
          <p>
            <strong>{t('home.firstGame.title')}</strong> {t('home.firstGame.text')}
          </p>
          <div className="actions">
            <Link className="btn" to="/jogar?guiada=1">
              {t('learn.firstGame')}
            </Link>
          </div>
        </section>
      )}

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
