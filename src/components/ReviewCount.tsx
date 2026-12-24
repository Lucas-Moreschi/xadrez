import { MOVE_CLASSES, type GameReview, type MoveClass } from '../analysis/review';
import { useI18n } from '../i18n';
import type { Side } from '../chess/clock';
import { ClassIcon } from './ClassIcon';

interface Props {
  review: GameReview;
  names: { white: string; black: string };
  /** posição mostrada agora, para o clique seguinte ir ao próximo lance daquele tipo */
  ply: number;
  onSelect: (ply: number) => void;
}

/** O placar da análise: quantos lances de cada tipo cada lado fez. Tocar num número leva até o lance. */
export function ReviewCount({ review, names, ply, onSelect }: Props) {
  const { t, count, lang } = useI18n();
  const decimal = new Intl.NumberFormat(lang === 'pt' ? 'pt-BR' : 'en', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const jump = (side: Side, kind: MoveClass) => {
    const plies = review.moves.filter((move) => move.side === side && move.class === kind).map((move) => move.ply);
    onSelect(plies.find((value) => value > ply) ?? plies[0]);
  };
  const cell = (side: Side, kind: MoveClass) => {
    const n = review[side].counts[kind];
    return (
      <td>
        {n === 0 ? (
          <span className="placar__zero">0</span>
        ) : (
          <button type="button" className="placar__n" style={{ color: `color-mix(in srgb, var(--c-${kind}) 62%, var(--ink))` }} title={t('review.goTo')} aria-label={`${count('review.countOf', n)}: ${t(`class.${kind}`)}, ${side === 'w' ? names.white : names.black}`} onClick={() => jump(side, kind)}>
            {n}
          </button>
        )}
      </td>
    );
  };
  const total = (side: Side) => {
    const name = side === 'w' ? names.white : names.black;
    return (
      <th scope="col" title={name}>
        <span className={`strip__dot strip__dot--${side}`} aria-hidden="true" /> {review[side].accuracy === null ? '–' : decimal.format(review[side].accuracy)}
        <span className="visually-hidden">{review[side].accuracy === null ? '' : '%'} {name}</span>
      </th>
    );
  };
  return (
    <table className="placar">
      <thead>
        <tr className="placar__precisao">
          {total('w')}
          <td>{t('review.accuracy')}</td>
          {total('b')}
        </tr>
      </thead>
      <tbody>
        {MOVE_CLASSES.map((kind) => (
          <tr key={kind} className={review.w.counts[kind] + review.b.counts[kind] === 0 ? 'placar__vazia' : undefined}>
            {cell('w', kind)}
            <th scope="row">
              <ClassIcon kind={kind} /> {t(`class.${kind}`)}
            </th>
            {cell('b', kind)}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
