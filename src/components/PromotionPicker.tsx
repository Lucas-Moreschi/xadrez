import { useEffect, useRef } from 'react';
import type { Side } from '../chess/clock';
import { useI18n } from '../i18n';

const CHOICES = [
  { piece: 'q', css: 'queen' },
  { piece: 'r', css: 'rook' },
  { piece: 'b', css: 'bishop' },
  { piece: 'n', css: 'knight' },
] as const;

interface Props {
  side: Side;
  onPick: (piece: string) => void;
  onCancel: () => void;
}

/** Escolha da peça quando um peão chega à última fileira. É um <dialog>: o foco fica preso nele e depois volta para o tabuleiro. */
export function PromotionPicker({ side, onPick, onCancel }: Props) {
  const { t } = useI18n();
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const before = document.activeElement;
    const node = dialog.current!;
    node.showModal();
    return () => {
      node.close();
      if (before instanceof HTMLElement && before.isConnected) before.focus({ preventScroll: true });
    };
  }, []);

  return (
    <dialog
      ref={dialog}
      className="promotion"
      aria-label={t('promotion.title')}
      onCancel={(event) => (event.preventDefault(), onCancel())}
      onClick={(event) => event.target === event.currentTarget && onCancel()}
      onContextMenu={(event) => (event.preventDefault(), onCancel())}
      // as teclas da tela de trás (setas, Enter) não valem com a escolha aberta
      onKeyDown={(event) => event.stopPropagation()}
    >
      <div className="promotion__box">
        <p className="promotion__title">{t('promotion.title')}</p>
        <div className="promotion__choices cg-wrap">
          {CHOICES.map(({ piece, css }) => (
            <button
              key={piece}
              type="button"
              className="promotion__choice"
              onClick={() => onPick(piece)}
            >
              {/* <piece> é o elemento que o chessground estiliza com a imagem da peça; o React não conhece essa tag */}
              <span
                aria-hidden="true"
                dangerouslySetInnerHTML={{ __html: `<piece class="${css} ${side === 'w' ? 'white' : 'black'}"></piece>` }}
              />
              <span>{t(`piece.${piece}`)}</span>
            </button>
          ))}
        </div>
        <button type="button" className="btn btn--quiet" onClick={onCancel}>
          {t('promotion.cancel')}
        </button>
      </div>
    </dialog>
  );
}
