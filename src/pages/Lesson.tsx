import { useState } from 'react';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { CoursePath } from '../components/CoursePath';
import { EnterZone } from '../components/EnterZone';
import { LoadFailed, Loading } from '../components/Loading';
import { Mesa } from '../components/Mesa';
import { MiniBoard } from '../components/MiniBoard';
import { usePageTitle } from '../components/title';
import { findLesson, nextLesson } from '../learn/catalog';
import { facing, sceneOf, testOf } from '../learn/firstBoard';
import { parked, unpark } from '../learn/parked';
import { dueReviews, markStudied, needed, recordTest, useLearnState, type LearnState, type TestOutcome } from '../learn/progress';
import { StepRunner } from '../learn/StepRunner';
import type { Lesson, TestStep } from '../learn/types';
import { useLesson } from '../learn/useLesson';
import { useI18n } from '../i18n';
import { logActivity } from '../progress/day';
import { upNext } from '../progress/plan';
import { playSound } from '../sound';
import { useProfile } from '../storage/profile';
import { useSettings } from '../storage/settings';

type Stage = 'intro' | 'steps' | 'ready' | 'test' | 'result';

/** Ao mudar de etapa sem mudar de tela, o foco vai para o título novo. */
const takeFocus = (title: HTMLElement | null) => title?.focus({ preventScroll: true });

/** A lição que ensina a primeira partida inteira: dali a pessoa vai jogar uma, com ajuda. */
const FIRST_GAME_LESSON = 'n0-25-primeira-partida-completa';

/** A resposta de uma pergunta, em texto, para rever no resultado. */
function Answer({ step }: { step: TestStep }) {
  const { t, tx, san } = useI18n();
  const answer =
    step.type === 'choice'
      ? tx(step.options[step.answer])
      : step.type === 'squares'
        ? step.answer.join(', ')
        : step.type === 'move'
          ? san(step.solutions[0])
          : step.moves.map((move) => san(move.split('|')[0])).join(' ');
  return (
    <li className="erradas__item">
      {step.fen && <MiniBoard fen={step.fen} orientation={facing(step)} />}
      <div>
        <p>{tx(step.text)}</p>
        <p>
          <strong>{t('learn.answerIs', { answer })}</strong>
        </p>
        {step.explain && <p>{tx(step.explain)}</p>}
      </div>
    </li>
  );
}

/** Baixa a lição pedida no endereço e a entrega pronta para a tela. */
export default function LessonPage() {
  const { lessonId = '' } = useParams();
  const [params] = useSearchParams();
  const { t, tx } = useI18n();
  const info = findLesson(lessonId);
  const { lesson, failed, retry } = useLesson(info?.id);
  const learn = useLearnState();
  const direct = params.get('modo') === 'prova';
  usePageTitle(info ? tx(info.title) : t('learn.back'));

  if (!info) {
    return (
      <div className="page">
        <h1 className="page__title">{t('learn.notFound')}</h1>
        <Link className="btn" to="/aprender">
          {t('learn.back')}
        </Link>
      </div>
    );
  }
  if (failed) return <LoadFailed onRetry={retry} />;
  if (!lesson || !learn.loaded) return <Loading />;
  // a chave faz cada lição começar do zero, sem sobras da anterior
  return <LessonView key={`${lesson.id}:${direct}`} lesson={lesson} learn={learn} direct={direct} />;
}

/** Uma lição: a aula passo a passo, depois a prova. Com ?modo=prova vai direto à prova (testar e pular, ou revisão). */
function LessonView({ lesson, learn, direct }: { lesson: Lesson; learn: LearnState; direct: boolean }) {
  const navigate = useNavigate();
  const { t, tx, count } = useI18n();
  const start = Boolean((useLocation().state as { start?: boolean } | null)?.start);
  const profile = useProfile();
  const { settings } = useSettings();
  const [stage, setStage] = useState<Stage>(() => {
    if (direct) return 'test';
    if (!start) return 'intro';
    // Já viu a aula até o fim e não a deixou no meio: falta só a prova.
    const seen = learn.lessons.get(lesson.id);
    return seen?.studied && !seen.done && !parked(`aula:${lesson.id}`, lesson.steps.length) ? 'ready' : 'steps';
  });
  const [round, setRound] = useState(0);
  const [outcome, setOutcome] = useState<(TestOutcome & { right: number; missed: TestStep[] }) | null>(null);
  // A prova é sorteada uma vez por tentativa; gravar o resultado não pode trocá-la no meio.
  const [test, setTest] = useState(() => testOf(lesson, learn.lessons.get(lesson.id)));

  const progress = learn.lessons.get(lesson.id);
  const isReview = direct && Boolean(progress?.done);
  const exit = () => navigate('/aprender');
  // Quem já sabe as regras segue a ordem dele no nível 0; os outros, a ordem do curso.
  const following = profile.knowsRules && lesson.level === 0 ? upNext(profile, { ...learn, lessons: new Map(learn.lessons).set(lesson.id, { done: true, best: 1, attempts: 1 }) }) : nextLesson(lesson);
  const pausedStudy = parked(`aula:${lesson.id}`, lesson.steps.length);
  const pausedTest = parked(`prova:${lesson.id}`, lesson.test.length);
  const again = (next: 'steps' | 'test') => {
    setTest(testOf(lesson, progress));
    setRound((n) => n + 1);
    setStage(next);
  };

  if (stage === 'steps') {
    return (
      <StepRunner
        key={`aula-${round}`}
        saveAs={`aula:${lesson.id}`}
        steps={lesson.steps}
        mode="learn"
        title={tx(lesson.title)}
        onExit={exit}
        exitLabel={t('learn.back')}
        onFinish={() => {
          void markStudied(lesson.id);
          setStage('ready');
        }}
      />
    );
  }

  if (stage === 'test') {
    return (
      <StepRunner
        key={`prova-${round}`}
        saveAs={`prova:${lesson.id}`}
        steps={test.steps}
        seed={test.seed}
        mode="test"
        title={tx(lesson.title)}
        label={t(isReview ? 'learn.reviewLabel' : 'learn.testLabel')}
        onExit={exit}
        exitLabel={t('learn.back')}
        onFinish={async (results) => {
          const result = await recordTest(lesson.id, results);
          if (result.counts) void logActivity(result.counts);
          setOutcome({ ...result, right: results.filter(Boolean).length, missed: test.steps.filter((_, i) => !results[i]) });
          if (result.passed && settings.sound) playSound('end');
          setStage('result');
        }}
      />
    );
  }

  const passed = stage === 'result' && outcome?.passed;
  // Terminou uma revisão e há outra esperando: ela vem antes de lição nova.
  const nextReview = outcome?.counts === 'reviews' ? dueReviews(learn).find((id) => id !== lesson.id && findLesson(id)) : undefined;
  const firstGame = lesson.id === FIRST_GAME_LESSON && !nextReview;
  const scene = stage === 'ready' ? sceneOf(test.steps, `prova:${lesson.id}`) : sceneOf(lesson.steps, `aula:${lesson.id}`);
  return (
    <div className="cena cena--licao">
      {/* a chave muda com a etapa: cada uma entra como tela nova */}
      <EnterZone key={stage} className="cena__texto">
        <Link className="backlink" to="/aprender">
          ‹ {t('learn.back')}
        </Link>

        {stage === 'intro' && (
          <>
            <h1 className="cena__titulo">{tx(lesson.title)}</h1>
            <p className="cena__lede">{tx(lesson.summary)}</p>
            <p className="cena__nota">
              {t(`learn.level.${lesson.level}.name`)}, {t('learn.minutes', { n: lesson.minutes })}, {count('learn.questions', lesson.test.length)}
              {progress?.done ? `. ${t('learn.bestScore', { n: Math.round(progress.best * 100) })}` : ''}
            </p>
            <div className="cena__acoes">
              <button type="button" className="btn btn--primary btn--large" onClick={() => setStage('steps')}>
                {pausedStudy ? t('learn.resume', { n: pausedStudy.index + 1, total: lesson.steps.length }) : t(progress?.studied ? 'learn.again' : 'learn.start')}
              </button>
              {pausedStudy && (
                <button type="button" className="btn" onClick={() => (unpark(`aula:${lesson.id}`), setStage('steps'))}>
                  {t('learn.fromStart')}
                </button>
              )}
              <button type="button" className="btn" onClick={() => setStage('test')}>
                {pausedTest ? t('learn.resumeTest', { n: pausedTest.index + 1, total: lesson.test.length }) : t(progress?.done ? 'learn.retest' : 'learn.testOut')}
              </button>
            </div>
            {!progress?.done && <p className="cena__nota">{t('learn.testOutHelp')}</p>}
          </>
        )}

        {stage === 'ready' && (
          <>
            <h1 ref={takeFocus} tabIndex={-1} className="cena__titulo">
              {t('learn.ready')}
            </h1>
            <p className="cena__lede">{t('learn.readyForTest', { n: lesson.test.length, need: needed(lesson.test.length) })}</p>
            <div className="cena__acoes">
              <button type="button" className="btn btn--primary btn--large" onClick={() => setStage('test')}>
                {t('learn.startTest')}
              </button>
              <button type="button" className="btn" onClick={() => again('steps')}>
                {t('learn.again')}
              </button>
            </div>
          </>
        )}

        {stage === 'result' && outcome && (
          <>
            <h1 ref={takeFocus} tabIndex={-1} className="cena__titulo">
              {t(outcome.passed ? 'learn.passed' : outcome.right === needed(lesson.test.length) - 1 ? 'learn.almost' : 'learn.notYet')}
            </h1>
            <p className="cena__lede">
              {t('learn.scoreLine', { right: outcome.right, total: lesson.test.length })}{' '}
              {outcome.passed ? count('learn.reviewIn', outcome.days) : t('learn.failed', { need: needed(lesson.test.length) })}
            </p>
            {outcome.missed.length > 0 && (
              <details className="cena__nota erradas">
                <summary>{t('learn.missed')}</summary>
                <ul>
                  {outcome.missed.map((step, i) => (
                    <Answer key={i} step={step} />
                  ))}
                </ul>
              </details>
            )}
            <div className="cena__acoes">
              {nextReview && (
                <Link className="btn btn--primary btn--large" to={`/aprender/${nextReview}?modo=prova`}>
                  {t('learn.nextReview', { title: tx(findLesson(nextReview)!.title) })}
                </Link>
              )}
              {outcome.passed && firstGame && (
                <Link className="btn btn--primary btn--large" to="/jogar?guiada=1">
                  {t('learn.firstGame')}
                </Link>
              )}
              {outcome.passed && following && !nextReview && (
                <Link className={`btn${firstGame ? '' : ' btn--primary btn--large'}`} to={`/aprender/${following.id}`}>
                  {t('learn.next', { title: tx(following.title) })}
                </Link>
              )}
              {!outcome.passed && (
                <button type="button" className="btn btn--primary btn--large" onClick={() => again('steps')}>
                  {t('learn.studyAgain')}
                </button>
              )}
              <button type="button" className="btn" onClick={() => again('test')}>
                {t('learn.retest')}
              </button>
              <Link className="btn" to="/aprender">
                {t('learn.backToList')}
              </Link>
            </div>
          </>
        )}
      </EnterZone>

      <Mesa key={`${stage}${scene.fen}`} fen={scene.fen} orientation={scene.orientation} onOpen={stage === 'intro' ? () => setStage('steps') : stage === 'ready' ? () => setStage('test') : undefined} />
      {passed && (
        <p className="carimbo" aria-hidden="true">
          {t('learn.stamp')}
        </p>
      )}
      {passed && learn.loaded && (
        <div className="cena__pe">
          <CoursePath profile={profile} learn={learn} />
        </div>
      )}
    </div>
  );
}
