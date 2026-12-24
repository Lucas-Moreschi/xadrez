import { useI18n, type MessageKey } from '../i18n';

/** Algo não carregou: o que houve e o botão para tentar de novo, sem precisar sair da tela. */
export function LoadError({ onRetry, text = 'train.loadError' }: { onRetry: () => void; text?: MessageKey }) {
  const { t } = useI18n();
  return (
    <div role="alert">
      <p className="feedback feedback--wrong">{t(text)}</p>
      <div className="actions">
        <button type="button" className="btn btn--primary" onClick={onRetry}>
          {t('train.tryAgain')}
        </button>
      </div>
    </div>
  );
}
