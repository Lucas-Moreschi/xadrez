import { useI18n } from '../i18n';
import { useKeys } from './teclas';
import { CHALLENGES, type Challenge } from '../train/challenge';

export function ChallengePicker({ value, onChange }: { value: Challenge; onChange: (value: Challenge) => void }) {
  const { t } = useI18n();
  return (
    <fieldset className="field">
      <legend>{t('train.challenge')}</legend>
      <div className="segmented">
        {CHALLENGES.map((item) => (
          <label key={item} className="segmented__option">
            <input type="radio" name="challenge" checked={value === item} onChange={() => onChange(item)} />
            <span>{t(`train.challenge.${item}`)}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/** Setas para passar uma solução lance a lance, na tela e no teclado. */
export function SolutionStepper({ at, total, onChange }: { at: number; total: number; onChange: (at: number) => void }) {
  const { t } = useI18n();
  useKeys((key) => {
    const to = { ArrowLeft: at - 1, ArrowRight: at + 1, Home: 0, End: total }[key];
    if (to === undefined) return false;
    if (to >= 0 && to <= total) onChange(to);
    return true;
  });
  return (
    <div className="stepper" role="group" aria-label={t('train.replay')}>
      <button type="button" className="btn" onClick={() => onChange(0)} disabled={at === 0} aria-label={t('viewer.first')}>
        «
      </button>
      <button type="button" className="btn" onClick={() => onChange(at - 1)} disabled={at === 0} aria-label={t('viewer.prev')}>
        ‹
      </button>
      <button type="button" className="btn" onClick={() => onChange(at + 1)} disabled={at === total} aria-label={t('viewer.next')}>
        ›
      </button>
      <button type="button" className="btn" onClick={() => onChange(total)} disabled={at === total} aria-label={t('viewer.last')}>
        »
      </button>
    </div>
  );
}
