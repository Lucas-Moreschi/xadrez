import { Link } from 'react-router-dom';
import { useI18n } from '../i18n';
import { playSound } from '../sound';
import { useSettings } from '../storage/settings';
import { More } from './More';

/** Engrenagem das telas com tabuleiro: liga e desliga som e efeitos sem sair da partida. */
export function Gear() {
  const { t } = useI18n();
  const { settings, update } = useSettings();
  return (
    <More
      stay
      className="mais--gear"
      name={t('gear.title')}
      label={
        <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinejoin="round">
          <circle cx="12" cy="12" r="3.2" />
          <path d="M10.200 2.800h3.600l.6 2.700 1.700.9 2.600-.9 1.800 3.100-2 1.900v2l2 1.900-1.800 3.100-2.600-.9-1.700.9-.6 2.700h-3.600l-.6-2.700-1.700-.9-2.600.9-1.800-3.100 2-1.900v-2l-2-1.900 1.800-3.100 2.600.9 1.700-.9z" />
        </svg>
      }
    >
      {(['sound', 'effects', 'coordinates'] as const).map((key) => (
        <label key={key} className="switch">
          <input
            type="checkbox"
            checked={settings[key]}
            onChange={(event) => {
              update({ [key]: event.target.checked });
              if (key === 'sound' && event.target.checked) playSound('move');
            }}
          />
          <span>{t(`settings.${key}`)}</span>
        </label>
      ))}
      <Link className="btn" to="/ajustes">
        {t('gear.all')}
      </Link>
    </More>
  );
}
