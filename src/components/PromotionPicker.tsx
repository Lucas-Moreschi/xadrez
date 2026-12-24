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

/** Escolha da peça quando um peão chega à última fileira. */
export function PromotionPicker({ side, onPick, onCancel }: Props) {
  const { t } = useI18n();
  const first = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    first.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onCancel();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onCancel]);

  return (
    <div className="promotion" role="dialog" aria-modal="true" aria-label={t('promotion.title')} onClick={onCancel} onContextMenu={(event) => (event.preventDefault(), onCancel())}>
      <div className="promotion__box" onClick={(event) => event.stopPropagation()}>
        <p className="promotion__title">{t('promotion.title')}</p>
        <div className="promotion__choices cg-wrap">
          {CHOICES.map(({ piece, css }, index) => (
            <button
              key={piece}
              ref={index === 0 ? first : undefined}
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
    </div>
  );
}
