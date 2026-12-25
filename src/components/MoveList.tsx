import { useEffect, useRef } from 'react';
import { CLASS_GLYPH, type MoveClass } from '../analysis/review';
import { useI18n } from '../i18n';

interface Props {
  /** lances em SAN (inglês), do primeiro ao último */
  moves: readonly string[];
  /** quantos lances já foram jogados na posição mostrada (o último deles fica destacado) */
  current: number;
  /** se informado, os lances viram botões para pular até aquela posição */
  onSelect?: (ply: number) => void;
  /** classificação de cada lance pela análise (mesmo índice de `moves`) */
  marks?: ReadonlyArray<MoveClass | undefined>;
  /** número do primeiro lance e de quem é (para partidas que começam de uma posição montada) */
  startPly?: number;
}

/** A planilha da partida: número do lance, lance das brancas, lance das pretas. */
export function MoveList({ moves, current, onSelect, marks, startPly = 0 }: Props) {
  const { t, san } = useI18n();
  const active = useRef<HTMLElement | null>(null);

  useEffect(() => {
    // Rola só a lista. scrollIntoView rolaria a página junto, e no celular o tabuleiro sairia da tela a cada lance.
    const list = active.current?.closest('.moves');
    if (!active.current || !list) return;
    const [cell, box] = [active.current.getBoundingClientRect(), list.getBoundingClientRect()];
    if (cell.top < box.top) list.scrollTop -= box.top - cell.top + 8;
    else if (cell.bottom > box.bottom) list.scrollTop += cell.bottom - box.bottom + 8;
    // No celular a partida mostra os lances numa linha só.
    if (cell.left < box.left || cell.right > box.right) list.scrollLeft += cell.left - box.left - box.width / 2;
  }, [current, moves.length]);

  if (moves.length === 0) {
    return <p className="moves moves--empty">{t('moves.empty')}</p>;
  }

  // Cada linha tem o lance das brancas e o das pretas. Se a posição inicial tem as pretas na vez, a primeira casa fica vazia.
  const offset = startPly % 2;
  const rows: Array<[number | null, number | null]> = [];
  for (let i = -offset; i < moves.length; i += 2) rows.push([i >= 0 ? i : null, i + 1 < moves.length ? i + 1 : null]);
  const firstNumber = Math.floor(startPly / 2) + 1;

  const cell = (index: number | null) => {
    if (index === null) return <span className="moves__cell" />;
    const text = moves[index];
    const ply = index + 1;
    const mark = marks?.[index];
    const glyph = mark ? CLASS_GLYPH[mark] : undefined;
    const isCurrent = ply === current;
    const className = `moves__cell${isCurrent ? ' moves__cell--current' : ''}${glyph ? ` moves__cell--${mark}` : ''}`;
    const setActive = (node: HTMLElement | null) => {
      if (isCurrent) active.current = node;
    };
    const content = (
      <>
        {san(text)}
        {glyph && (
          <>
            <span className="moves__glyph" aria-hidden="true">
              {glyph}
            </span>
            <span className="visually-hidden">, {t(`class.${mark!}`)}</span>
          </>
        )}
      </>
    );
    return onSelect ? (
      <button type="button" ref={setActive} className={className} aria-current={isCurrent ? 'true' : undefined} onClick={() => onSelect(ply)}>
        {content}
      </button>
    ) : (
      <span ref={setActive} className={className} aria-current={isCurrent ? 'true' : undefined}>
        {content}
      </span>
    );
  };

  return (
    <ol className="moves" aria-label={t('moves.title')}>
      {rows.map(([white, black], index) => (
        <li key={index} className="moves__row">
          <span className="moves__number">{firstNumber + index}.</span>
          {white === null && index === 0 ? <span className="moves__cell">…</span> : cell(white)}
          {cell(black)}
        </li>
      ))}
    </ol>
  );
}
