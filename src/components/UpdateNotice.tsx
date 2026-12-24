import { useI18n } from '../i18n';
import { applyUpdate, useUpdateReady } from '../update';

/** "Há uma versão nova": a pessoa troca quando quiser. Não aparece nas telas de jogo e exercício. */
export function UpdateNotice() {
  const { t } = useI18n();
  const [ready, dismiss] = useUpdateReady();
  return (
    <div role="status">
      {ready && (
        <div className="versao">
          <p>{t('update.text')}</p>
          <button type="button" className="btn" onClick={applyUpdate}>
            {t('update.now')}
          </button>
          <button type="button" className="btn btn--quiet" onClick={dismiss}>
            {t('update.later')}
          </button>
        </div>
      )}
    </div>
  );
}
