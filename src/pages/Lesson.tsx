import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { findLesson, nextLesson } from '../learn/catalog';
import { parked, unpark } from '../learn/parked';
import { markStudied, PASS, recordTest, useLearnState } from '../learn/progress';
import { StepRunner } from '../learn/StepRunner';
import { useI18n } from '../i18n';
import { logActivity } from '../progress/day';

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
  const [stage, setStage] = useState<Stage>(direct ? 'test' : 'intro');
  const [round, setRound] = useState(0);
  const [outcome, setOutcome] = useState<{ passed: boolean; score: number; right: number } | null>(null);

  useEffect(() => {
    setStage(direct ? 'test' : 'intro');
    setOutcome(null);
  }, [lessonId, direct]);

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
          setStage('result');
        }}
      />
    );
  }

  return (
    <div className="page page--narrow">
      <Link className="backlink" to="/aprender">
        ‹ {t('learn.back')}
      </Link>
      <header className="page__header">
        <h1 className="page__title">{tx(lesson.title)}</h1>
      </header>

      {stage === 'intro' && (
        <>
          <p className="lede">{tx(lesson.summary)}</p>
          <p className="fineprint">
            {t(`learn.level.${lesson.level}.name`)}, {t('learn.minutes', { n: lesson.minutes })}, {count('learn.questions', lesson.test.length)}
            {progress?.done ? `. ${t('learn.bestScore', { n: Math.round(progress.best * 100) })}` : ''}
          </p>
          <div className="actions">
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
          {!progress?.done && <p className="fineprint">{t('learn.testOutHelp')}</p>}
        </>
      )}

      {stage === 'ready' && (
        <>
          <p className="lede">{t('learn.readyForTest', { n: lesson.test.length, pass: Math.round(PASS * 100) })}</p>
          <div className="actions">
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
          <p className={`scorecard scorecard--${outcome.passed ? 'pass' : 'fail'}`}>
            <span className="scorecard__number">
              {outcome.right} / {lesson.test.length}
            </span>
            <span>{t(outcome.passed ? 'learn.passed' : 'learn.failed', { pass: Math.round(PASS * 100) })}</span>
          </p>
          {outcome.passed && <p className="fineprint">{t('learn.reviewScheduled')}</p>}
          <div className="actions">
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
    </div>
  );
}
