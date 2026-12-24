import { useI18n } from '../i18n';
import type { Refutation } from '../train/why';

/** Por que o lance não deu certo, na barra embaixo do tabuleiro. */
export function WhyText({ why, over = false }: { why: Refutation; over?: boolean }) {
  const { t } = useI18n();
  if (why.thinking) return t('why.thinking');
  return why.text(over) || t('bar.again');
}

/** Enquanto o castigo toca, o botão devolve o tabuleiro na hora; depois, mostra de novo. `over`: o exercício já acabou. */
export function WhyButton({ why, over = false }: { why: Refutation; over?: boolean }) {
  const { t } = useI18n();
  if (why.demo) {
    return (
      <button type="button" className="btn" onClick={why.stop}>
        {t(over ? 'why.back' : 'why.tryNow')}
      </button>
    );
  }
  if (!why.canReplay) return null;
  return (
    <button type="button" className="btn" onClick={why.replay}>
      {t('why.again')}
    </button>
  );
}
