import { Component, type ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import { useI18n } from '../i18n';

function Notice() {
  const { t } = useI18n();
  return (
    <div className="page page--narrow" role="alert">
      <h1 className="page__title">{t('rescue.title')}</h1>
      <p className="lede">{t('rescue.text')}</p>
      <div className="actions">
        <button type="button" className="btn btn--primary btn--large" onClick={() => window.location.reload()}>
          {t('rescue.reload')}
        </button>
      </div>
    </div>
  );
}

/** Se algo dentro dela falha, mostra `fallback`. Sem isso, o React apaga o app inteiro e sobra uma tela em branco. */
export class Boundary extends Component<{ fallback: ReactNode; /** quando muda, tenta de novo */ at?: string; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError = () => ({ failed: true });
  componentDidUpdate(before: { at?: string }) {
    if (this.state.failed && before.at !== this.props.at) this.setState({ failed: false });
  }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

/** Protege a tela aberta: o menu continua, e ir para outra tela tenta de novo. */
export function Rescue({ children }: { children: ReactNode }) {
  const { pathname } = useLocation();
  return (
    <Boundary at={pathname} fallback={<Notice />}>
      {children}
    </Boundary>
  );
}
