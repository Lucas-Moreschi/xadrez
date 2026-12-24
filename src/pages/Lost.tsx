import { Link } from 'react-router-dom';
import { useI18n } from '../i18n';

/** Endereço que não existe. */
export function Lost() {
  const { t } = useI18n();
  return (
    <div className="page page--narrow">
      <h1 className="page__title">{t('lost.title')}</h1>
      <p className="lede">{t('lost.text')}</p>
      <div className="actions">
        <Link className="btn btn--primary btn--large" to="/">
          {t('lost.home')}
        </Link>
      </div>
    </div>
  );
}
