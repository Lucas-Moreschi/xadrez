import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { LEVELS, placementQuestions, type Level } from '../learn/catalog';
import { park, parked, unpark } from '../learn/parked';
import { scoreOf } from '../learn/progress';
import { StepRunner } from '../learn/StepRunner';
import { useI18n } from '../i18n';
import { updateProfile } from '../storage/profile';

const PER_LEVEL = 5;
const NEEDED = 0.8;

const saveName = (level: Level) => `nivelamento:${level}`;

/** Nível e pergunta em que o teste foi deixado no meio. */
function findPaused(): { level: Level; index: number; total: number } | null {
  for (const level of LEVELS) {
    const total = placementQuestions(level, PER_LEVEL).length;
    const found = parked(saveName(level), total);
    if (found) return { level, index: found.index, total };
  }
  return null;
}

/**
 * Teste de nivelamento: cinco perguntas de cada nível, do mais fácil ao mais difícil.
 * Para no primeiro nível em que o jogador acerta menos de quatro, e é ali que ele começa.
 */
export default function PlacementPage() {
  const { t } = useI18n();
  const navigate = useNavigate();
  const [level, setLevel] = useState<Level | null>(null);
  const [placed, setPlaced] = useState<Level | null>(null);
  const [paused] = useState(findPaused);
  const questions = useMemo(() => (level === null ? [] : placementQuestions(level, PER_LEVEL)), [level]);

  const finish = (result: Level) => {
    setPlaced(result);
    setLevel(null);
    void updateProfile({ placedLevel: result });
  };

  if (level !== null && questions.length > 0) {
    return (
      <StepRunner
        key={level}
        steps={questions}
        saveAs={saveName(level)}
        mode="test"
        title={t(`learn.level.${level}.name`)}
        label={t('learn.placement')}
        onExit={() => navigate('/aprender')}
        exitLabel={t('learn.back')}
        onFinish={(results) => {
          const passed = scoreOf(results) >= NEEDED;
          const next = LEVELS.find((value) => value > level && placementQuestions(value, PER_LEVEL).length > 0);
          if (!passed) finish(level);
          else if (next === undefined) finish(Math.min(4, level + 1) as Level);
          else {
            // Já guarda o nível seguinte: sair agora não faz repetir o que acabou de passar.
            park(saveName(next), 0, [], placementQuestions(next, PER_LEVEL).length);
            setLevel(next);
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
            {paused ? t('learn.placementPaused', { level: t(`learn.level.${paused.level}.name`), n: paused.index + 1, total: paused.total }) : t('learn.placementIntro')}
          </p>
          <div className="actions">
            {paused && (
              <button type="button" className="btn btn--primary btn--large" onClick={() => setLevel(paused.level)}>
                {t('learn.placementResume')}
              </button>
            )}
            <button type="button" className={`btn${paused ? '' : ' btn--primary btn--large'}`} onClick={() => (unpark(...LEVELS.map(saveName)), setLevel(0))}>
              {t(paused ? 'learn.placementRestart' : 'learn.placementStart')}
            </button>
            <button type="button" className="btn" onClick={() => (unpark(...LEVELS.map(saveName)), void updateProfile({ placedLevel: 0 }), navigate('/aprender'))}>
              {t('learn.placementSkip')}
            </button>
          </div>
        </>
      ) : (
        <>
          <p className="scorecard scorecard--pass">
            <span className="scorecard__number">{t(`learn.level.${placed}.name`)}</span>
            <span>{t('learn.placementResult')}</span>
          </p>
          <p className="fineprint">{t('learn.placementNote')}</p>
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
