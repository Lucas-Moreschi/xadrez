import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { LoadFailed, Loading } from '../components/Loading';
import { LEVELS, type Level } from '../learn/catalog';
import { park, parked, unpark } from '../learn/parked';
import { passedLevel, PER_LEVEL, placementQuestions, settled } from '../learn/placement';
import { StepRunner } from '../learn/StepRunner';
import type { TestStep } from '../learn/types';
import { useI18n } from '../i18n';
import { updateProfile } from '../storage/profile';

const saveName = (level: Level) => `nivelamento:${level}`;
const newSeed = () => 1 + Math.floor(Math.random() * 1e6);

/** Nível e pergunta em que o teste foi deixado no meio. */
function findPaused(): { level: Level; index: number; seed: number } | null {
  for (const level of LEVELS) {
    const found = parked(saveName(level), PER_LEVEL);
    if (found?.seed) return { level, index: found.index, seed: found.seed };
  }
  return null;
}

/**
 * Teste de nivelamento: até seis perguntas de cada nível, do mais fácil ao mais difícil, sorteadas a cada vez.
 * Para no primeiro nível em que faltam acertos, e é ali que o jogador começa.
 */
export default function PlacementPage() {
  const { t } = useI18n();
  const navigate = useNavigate();
  const [now, setNow] = useState<{ level: Level; seed: number } | null>(null);
  const [questions, setQuestions] = useState<TestStep[] | null | 'error'>(null);
  const [round, setRound] = useState(0);
  const [placed, setPlaced] = useState<Level | null>(null);
  const [paused] = useState(findPaused);

  useEffect(() => {
    setQuestions(null);
    if (!now) return;
    let alive = true;
    placementQuestions(now.level, now.seed).then(
      (list) => alive && setQuestions(list),
      () => alive && setQuestions('error'),
    );
    return () => {
      alive = false;
    };
  }, [now, round]);

  const finish = (result: Level) => {
    setPlaced(result);
    setNow(null);
    void updateProfile({ placedLevel: result, knowsRules: false });
  };

  if (now) {
    if (questions === 'error') return <LoadFailed onRetry={() => setRound((n) => n + 1)} />;
    if (!questions) return <Loading />;
    return (
      <StepRunner
        key={now.level}
        steps={questions}
        saveAs={saveName(now.level)}
        seed={now.seed}
        mode="test"
        canPass
        enough={settled}
        title={t(`learn.level.${now.level}.name`)}
        label={t('learn.placement')}
        onExit={() => navigate('/aprender')}
        exitLabel={t('learn.back')}
        onFinish={(results) => {
          const next = LEVELS.find((value) => value > now.level);
          if (!passedLevel(results) || next === undefined) finish(now.level);
          else {
            // Já guarda o nível seguinte: sair agora não faz repetir o que acabou de passar.
            const seed = newSeed();
            park(saveName(next), 0, [], PER_LEVEL, seed);
            setNow({ level: next, seed });
          }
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
        <h1 className="page__title">{t('learn.placementTitle')}</h1>
      </header>
      {placed === null ? (
        <>
          <p className="lede">
            {paused ? t('learn.placementPaused', { level: t(`learn.level.${paused.level}.name`), n: paused.index + 1, total: PER_LEVEL }) : t('learn.placementIntro')}
          </p>
          <div className="actions">
            {paused && (
              <button type="button" className="btn btn--primary btn--large" onClick={() => setNow(paused)}>
                {t('learn.placementResume')}
              </button>
            )}
            <button type="button" className={`btn${paused ? '' : ' btn--primary btn--large'}`} onClick={() => (unpark(...LEVELS.map(saveName)), setNow({ level: 0, seed: newSeed() }))}>
              {t(paused ? 'learn.placementRestart' : 'learn.placementStart')}
            </button>
            <button type="button" className="btn" onClick={() => (unpark(...LEVELS.map(saveName)), void updateProfile({ placedLevel: 0, knowsRules: false }), navigate('/aprender'))}>
              {t('learn.placementSkip')}
            </button>
          </div>
        </>
      ) : (
        <>
          <p ref={(box) => box?.focus({ preventScroll: true })} tabIndex={-1} className="scorecard scorecard--pass">
            <span className="scorecard__number">{t(`learn.level.${placed}.name`)}</span>
            <span>{t('learn.placementResult')}</span>
          </p>
          {placed > 0 && <p className="fineprint">{t('learn.placementNote')}</p>}
          <div className="actions">
            <Link className="btn btn--primary btn--large" to="/aprender">
              {t('learn.placementGo')}
            </Link>
          </div>
        </>
      )}
    </div>
  );
}
