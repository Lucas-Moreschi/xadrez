import { VoiceButton } from '../learn/voice';
import type { ReactNode } from 'react';
import type { Side } from '../chess/clock';
import { useI18n } from '../i18n';
import { EnterZone } from './EnterZone';
import { Piece } from './Piece';

export type BarKind = 'right' | 'wrong' | 'info';

interface Props {
  /** cor da pessoa; sem ela a barra não mostra o rei */
  side?: Side;
  /** resultado do último lance; sem ele a barra diz de quem é a vez */
  kind?: BarKind;
  /** no lugar de "Você joga com as pretas", "Certo!" ou "Não é esse." */
  title?: ReactNode;
  children?: ReactNode;
  /** enunciado, repetido aqui só no celular, onde o painel fica abaixo da dobra; deixe vazio depois do resultado final */
  task?: ReactNode;
  /** botões */
  actions?: ReactNode;
}

/**
 * Barra colada embaixo do tabuleiro: diz com que cor a pessoa joga e de quem é a vez, e depois do lance
 * mostra ali mesmo o resultado e o botão de seguir, para ninguém precisar procurar isso longe das peças.
 */
export function MoveBar({ side, kind, title, children, task, actions }: Props) {
  const { t } = useI18n();

  const heading = title ?? (kind === 'right' ? t('bar.right') : kind === 'wrong' ? t('bar.wrong') : side ? t(`bar.you.${side}`) : null);
  return (
    <EnterZone className={`movebar${kind ? ` movebar--${kind}` : ''}`}>
      {task && <p className="movebar__task">{task}</p>}
      {side && <Piece name="king" side={side} className="movebar__king" />}
      <div className="movebar__text" role="status">
        {heading && (
          <strong className="movebar__title">
            {(kind === 'right' || kind === 'wrong') && (
              <span className="movebar__mark" aria-hidden="true">
                {kind === 'right' ? '✓' : '✗'}
              </span>
            )}
            {heading}
          </strong>
        )}
        {children && <span>{children}</span>}
      </div>
      <VoiceButton />
      {actions && <div className="movebar__actions">{actions}</div>}
    </EnterZone>
  );
}
