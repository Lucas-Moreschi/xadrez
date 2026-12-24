import { useState } from 'react';
import { useI18n } from '../i18n';
import { mainRhythm, MIN_TROUBLE_MOVES, rateOf, type Timing } from '../progress/timing';
import type { Rhythm } from '../storage/profile';
import { Meter } from './Meter';

const RHYTHMS: Rhythm[] = ['bullet', 'blitz', 'rapid', 'classical'];
const PHASES = ['open', 'mid', 'end'] as const;

/** Gestão de tempo no relatório: para onde vai o relógio, os erros no apuro e as derrotas na seta. */
export function TimingReport({ timing }: { timing: Timing }) {
  const { t, count, lang } = useI18n();
  const [picked, setPicked] = useState<Rhythm | null>(null);
  const available = RHYTHMS.filter((rhythm) => timing[rhythm]);
  const rhythm = picked && timing[picked] ? picked : mainRhythm(timing);
  const stats = rhythm && timing[rhythm];
  if (!stats) return <p className="field__note">{t('timing.none')}</p>;

  const number = (value: number) => value.toLocaleString(lang, { maximumFractionDigits: 1 });
  const total = PHASES.reduce((sum, phase) => sum + stats.phases[phase].seconds, 0);
  const calm = rateOf(stats.calm);
  const trouble = rateOf(stats.trouble);
  const enough = stats.trouble.moves >= MIN_TROUBLE_MOVES;
  const ratio = calm && trouble ? trouble / calm : 0;
  const errorRow = (label: string, rate: number | null) => (
    <li className="bars__row">
      <span>{label}</span>
      <Meter value={(rate ?? 0) * 100} label={rate === null ? '–' : `${number(rate * 100)}%`} />
      <span className="bars__value">{rate === null ? '–' : `${number(rate * 100)}%`}</span>
    </li>
  );

  return (
    <>
      {available.length > 1 && (
        <fieldset className="field">
          <legend className="visually-hidden">{t('timing.rhythm')}</legend>
          <div className="segmented">
            {available.map((value) => (
              <label key={value} className="segmented__option">
                <input type="radio" name="timing-rhythm" checked={rhythm === value} onChange={() => setPicked(value)} />
                <span>{t(`time.${value}`)}</span>
              </label>
            ))}
          </div>
        </fieldset>
      )}
      <p className="fineprint">{stats.games > 0 ? count('timing.help', stats.games) : t('timing.noClock')}</p>
      <div className="report">
        {stats.games > 0 && (
          <div>
            <h3 className="report__title">{t('timing.where')}</h3>
            <ul className="bars">
              {PHASES.map((phase) => {
                const { seconds, moves } = stats.phases[phase];
                const share = total > 0 ? Math.round((seconds / total) * 100) : 0;
                return (
                  <li key={phase} className="bars__row">
                    <span>
                      {t(`evolve.phase.${phase}`)}
                      {moves > 0 && <span className="bars__note">{t('timing.perMove', { n: number(seconds / moves) })}</span>}
                    </span>
                    <Meter value={share} label={`${share}%`} />
                    <span className="bars__value">{share}%</span>
                  </li>
                );
              })}
            </ul>
            <h3 className="report__title">{t('timing.long')}</h3>
            <p>
              {stats.long.moves === 0
                ? t('timing.long.none')
                : t('timing.long.detail', { n: number(stats.long.moves / stats.games), errors: Math.round(rateOf(stats.long)! * 100) })}
            </p>
          </div>
        )}
        <div>
          {stats.games > 0 && (
            <>
              <h3 className="report__title">{t('timing.errors')}</h3>
              <ul className="bars">
                {errorRow(t('timing.calm'), calm)}
                {enough && errorRow(t('timing.trouble'), trouble)}
              </ul>
              <p className="report__note">
                {enough ? (ratio >= 1.25 ? t('timing.trouble.worse', { x: number(ratio) }) : t('timing.trouble.same')) : t('timing.trouble.few', { n: stats.trouble.moves })}
              </p>
              <p className="fineprint">{t('timing.trouble.help', { n: stats.troubleGames, total: stats.games })}</p>
            </>
          )}
          <h3 className="report__title">{t('timing.flag')}</h3>
          {stats.losses === 0 ? (
            <p>{t('timing.flag.none')}</p>
          ) : (
            <p>
              {t('timing.flag.detail', { lost: stats.timeLosses, total: stats.losses, percent: Math.round((stats.timeLosses / stats.losses) * 100) })}
              {stats.timeLossesFine > 0 && ` ${count('timing.flag.fine', stats.timeLossesFine)}`}
            </p>
          )}
        </div>
      </div>
    </>
  );
}
