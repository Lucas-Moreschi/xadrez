import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { CoursePath } from '../components/CoursePath';
import { EnterZone } from '../components/EnterZone';
import { Mesa } from '../components/Mesa';
import { findLesson, nextLesson } from '../learn/catalog';
import { lessonScene } from '../learn/firstBoard';
import { parked, unpark } from '../learn/parked';
import { markStudied, PASS, recordTest, useLearnState } from '../learn/progress';
import { StepRunner } from '../learn/StepRunner';
import { useI18n } from '../i18n';
import { logActivity } from '../progress/day';
import { playSound } from '../sound';
import { useProfile } from '../storage/profile';
import { useSettings } from '../storage/settings';

type Stage = 'intro' | 'steps' | 'ready' | 'test' | 'result';

/** Uma lição: a aula passo a passo, depois a prova. Com ?modo=prova vai direto à prova (testar e pular, ou revisão). */
export default function LessonPage() {
  const { lessonId = '' } = useParams();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const { t, tx, count } = useI18n();
  const lesson = findLesson(lessonId);
  const learn = useLearnState();
  const direct = params.get('modo') === 'prova';
  const start = Boolean((useLocation().state as { start?: boolean } | null)?.start);
  const opening: Stage = direct ? 'test' : start ? 'steps' : 'intro';
  const profile = useProfile();
  const { settings } = useSettings();
  const [stage, setStage] = useState<Stage>(opening);
  const [round, setRound] = useState(0);
  const [outcome, setOutcome] = useState<{ passed: boolean; score: number; right: number } | null>(null);

  useEffect(() => {
    setStage(opening);
    setOutcome(null);
  }, [lessonId, opening]);

  if (!lesson) {
    return (
      <div className="page">
        <p className="empty">{t('learn.notFound')}</p>
        <Link className="btn" to="/aprender">
          {t('learn.back')}
        </Link>
      </div>
    );
  }

  const progress = learn.lessons.get(lesson.id);
  const isReview = direct && Boolean(progress?.done);
  const exit = () => navigate('/aprender');
  const following = nextLesson(lesson);
  const pausedStudy = parked(`aula:${lesson.id}`, lesson.steps.length);
  const pausedTest = parked(`prova:${lesson.id}`, lesson.test.length);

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
        steps={lesson.test}
        mode="test"
        title={tx(lesson.title)}
        label={t(isReview ? 'learn.reviewLabel' : 'learn.testLabel')}
        onExit={exit}
        exitLabel={t('learn.back')}
        onFinish={async (results) => {
          const result = await recordTest(lesson.id, results);
          void logActivity(isReview ? 'reviews' : 'lessons');
          setOutcome({ ...result, right: results.filter(Boolean).length });
          if (result.passed && settings.sound) playSound('end');
          setStage('result');
        }}
      />
    );
  }

  const passed = stage === 'result' && outcome?.passed;
  const scene = lessonScene(lesson, stage === 'ready' ? 'test' : 'steps');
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
            <h1 className="cena__titulo">{t('learn.ready')}</h1>
            <p className="cena__lede">{t('learn.readyForTest', { n: lesson.test.length, pass: Math.round(PASS * 100) })}</p>
            <div className="cena__acoes">
              <button type="button" className="btn btn--primary btn--large" onClick={() => setStage('test')}>
                {t('learn.startTest')}
              </button>
              <button type="button" className="btn" onClick={() => (setRound((n) => n + 1), setStage('steps'))}>
                {t('learn.again')}
              </button>
            </div>
          </>
        )}

        {stage === 'result' && outcome && (
          <>
            <h1 className="cena__titulo">{t(outcome.passed ? 'learn.passed' : 'learn.almost')}</h1>
            <p className="cena__lede">
              {t('learn.scoreLine', { right: outcome.right, total: lesson.test.length })}{' '}
              {outcome.passed ? t('learn.reviewScheduled') : t('learn.failed', { pass: Math.round(PASS * 100) })}
            </p>
            <div className="cena__acoes">
              {outcome.passed && following && (
                <Link className="btn btn--primary btn--large" to={`/aprender/${following.id}`}>
                  {t('learn.next', { title: tx(following.title) })}
                </Link>
              )}
              {!outcome.passed && (
                <button type="button" className="btn btn--primary btn--large" onClick={() => (setRound((n) => n + 1), setStage('steps'))}>
                  {t('learn.studyAgain')}
                </button>
              )}
              <button type="button" className="btn" onClick={() => (setRound((n) => n + 1), setStage('test'))}>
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
