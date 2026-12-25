import { useContext, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { Side } from '../chess/clock';
import { useI18n } from '../i18n';
import { CoachContext, CoachFace, useFollow } from './Coach';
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
  /** enunciado, repetido aqui só no celular, onde a fala fica em cima do tabuleiro; deixe vazio depois do resultado final */
  task?: ReactNode;
  /** botões */
  actions?: ReactNode;
}

/**
 * Barra colada embaixo do tabuleiro: diz com que cor a pessoa joga e de quem é a vez, e depois do lance
 * mostra ali mesmo o resultado e o botão de seguir, para ninguém precisar procurar isso longe das peças.
 * No celular ela se divide: a fala sobe, com o treinador, para cima do tabuleiro, e os botões ficam presos embaixo (celular.css).
 */
export function MoveBar({ side, kind, title, children, task, actions }: Props) {
  const { t } = useI18n();
  const coach = useContext(CoachContext);
  /** o treinador já diz isto no balão do painel */
  const said = Boolean(coach && kind);
  const over = said && !task;
  const box = useRef<HTMLDivElement>(null);
  useFollow(box, coach?.mouth ?? null, `${kind}${over}`);

  const heading = title ?? (kind === 'right' ? t('bar.right') : kind === 'wrong' ? t('bar.wrong') : side ? t(`bar.you.${side}`) : null);
  return (
    <EnterZone className={`movebar${kind ? ` movebar--${kind}` : ''}${said ? ' movebar--dito' : ''}`}>
      <div className="movebar__fala">
        <CoachFace mouth={coach?.mouth ?? null} />
        <div ref={box} className={`movebar__balao${task ? ' movebar__balao--tarefa' : ''}`}>
          {task && <p className="movebar__task">{task}</p>}
          <div className="movebar__vez">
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
          </div>
        </div>
      </div>
      {coach?.slot &&
        kind &&
        createPortal(
          // a barra já anuncia o mesmo texto ao leitor de tela
          <div className={`fala__resposta fala__resposta--${kind}${over ? ' fala__resposta--fim' : ''}`} aria-hidden="true">
            {heading && <strong className="fala__titulo">{heading}</strong>}
            {children && <span>{children}</span>}
          </div>,
          coach.slot,
        )}
      {actions && <div className="movebar__actions">{actions}</div>}
    </EnterZone>
  );
}
