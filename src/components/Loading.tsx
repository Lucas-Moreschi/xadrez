import { useI18n } from '../i18n';

/** Enquanto a tela ou a lição não chega. O CSS só o mostra depois de um instante, para não piscar em quem tem tudo no aparelho. */
export function Loading() {
  const { t } = useI18n();
  return (
    <p className="carregando" role="status">
      {t('common.loading')}
    </p>
  );
}

/** Não chegou: diz o motivo provável e deixa tentar de novo. */
export function LoadFailed({ onRetry }: { onRetry: () => void }) {
  const { t } = useI18n();
  return (
    <div className="page page--narrow" role="alert">
      <h1 className="page__title">{t('learn.offline.title')}</h1>
      <p className="lede">{t('learn.offline.text')}</p>
      <div className="actions">
        <button type="button" className="btn btn--primary btn--large" onClick={onRetry}>
          {t('common.retry')}
        </button>
      </div>
    </div>
  );
}
