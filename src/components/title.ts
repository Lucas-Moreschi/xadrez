import { useEffect } from 'react';
import { useI18n } from '../i18n';

/** Título da aba: "Problemas · Xadrez". Sem texto, não mexe: outra parte da tela cuida disso. */
export function usePageTitle(title: string | undefined): void {
  const name = useI18n().t('app.name');
  useEffect(() => {
    if (title !== undefined) document.title = title && title !== name ? `${title} · ${name}` : name;
  }, [title, name]);
}
