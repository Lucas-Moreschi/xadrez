import { Link } from 'react-router-dom';
import type { Lang } from '../chess/notation';
import { useI18n } from '../i18n';
import { useSettings, type AppTheme, type BoardTheme } from '../storage/settings';

const LANGUAGES: Array<{ value: Lang; label: string }> = [
  { value: 'pt', label: 'Português' },
  { value: 'en', label: 'English' },
];

const APP_THEMES: AppTheme[] = ['auto', 'light', 'dark'];
const THEMES: BoardTheme[] = ['wood', 'green', 'indigo'];

export function Settings() {
  const { t } = useI18n();
  const { settings, update } = useSettings();

  const toggle = (name: 'sound' | 'effects' | 'coordinates', label: string) => (
    <fieldset className="field">
      <legend>{label}</legend>
      <div className="segmented">
        {[true, false].map((value) => (
          <label key={String(value)} className="segmented__option">
            <input
              type="radio"
              name={name}
              checked={settings[name] === value}
              onChange={() => update({ [name]: value })}
            />
            <span>{t(value ? 'settings.on' : 'settings.off')}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );

  return (
    <div className="page page--narrow page--ajustes">
      <header className="page__header">
        <h1 className="page__title">{t('settings.title')}</h1>
      </header>

      <fieldset className="field">
        <legend>{t('settings.language')}</legend>
        <div className="segmented">
          {LANGUAGES.map(({ value, label }) => (
            <label key={value} className="segmented__option">
              <input type="radio" name="lang" checked={settings.lang === value} onChange={() => update({ lang: value })} />
              <span lang={value}>{label}</span>
            </label>
          ))}
        </div>
      </fieldset>

      <fieldset className="field">
        <legend>{t('settings.theme')}</legend>
        <div className="segmented">
          {APP_THEMES.map((theme) => (
            <label key={theme} className="segmented__option">
              <input type="radio" name="theme" checked={settings.theme === theme} onChange={() => update({ theme })} />
              <span>{t(`settings.theme.${theme}`)}</span>
            </label>
          ))}
        </div>
      </fieldset>

      <fieldset className="field">
        <legend>{t('settings.board')}</legend>
        <div className="swatches">
          {THEMES.map((theme) => (
            <label key={theme} className="swatch">
              <input
                type="radio"
                name="board"
                checked={settings.boardTheme === theme}
                onChange={() => update({ boardTheme: theme })}
              />
              <span className="swatch__board" data-board={theme} aria-hidden="true" />
              <span>{t(`settings.board.${theme}`)}</span>
            </label>
          ))}
        </div>
      </fieldset>

      {toggle('sound', t('settings.sound'))}
      {toggle('effects', t('settings.effects'))}
      {toggle('coordinates', t('settings.coordinates'))}

      <div className="field">
        <strong>{t('onb.again')}</strong>
        <span className="field__note">{t('onb.againHelp')}</span>
        <div className="actions">
          <Link className="btn" to="/bem-vindo?passeio=1">
            {t('onb.tour')}
          </Link>
          <Link className="btn" to="/bem-vindo">
            {t('onb.redo')}
          </Link>
        </div>
      </div>

      <p className="fineprint">{t('settings.data')}</p>
      <p className="fineprint">{t('settings.credits')}</p>
      <p className="fineprint">
        {t('settings.source')}{' '}
        <a href="https://github.com/Lucas-Moreschi/xadrez" target="_blank" rel="noreferrer">
          {t('settings.sourceLink')}
        </a>
      </p>
    </div>
  );
}
