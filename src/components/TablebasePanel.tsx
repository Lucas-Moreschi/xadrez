import { useEffect, useState } from 'react';
import { useI18n } from '../i18n';
import { judgeMove, probe, type TableEntry, type Verdict } from '../train/tablebase';

/** O que a tabela achou de um lance, em uma ou duas frases. */
export function useVerdictText(): (verdict: Verdict) => string {
  const { t, san } = useI18n();
  return ({ san: move, before, after, kept, better }) => {
    if (kept) return t(`table.kept.${before}`, { move: san(move) });
    const slip = before === 'draw' ? 'table.slip.draw.loss' : after === 'loss' ? 'table.slip.win.loss' : 'table.slip.win.draw';
    return `${t(slip, { move: san(move) })} ${t('table.better', { moves: better.slice(0, 4).map(san).join(', ') })}`;
  };
}

interface Props {
  fen: string;
  /** a posição anterior e o lance que trouxe até aqui, para dizer se ele manteve o resultado */
  previous: { fen: string; san: string } | null;
  over: boolean;
  onPlay: (san: string) => void;
}

/** O resultado exato da posição do tabuleiro (até 7 peças) e de cada lance possível. */
export function TablebasePanel({ fen, previous, over, onPlay }: Props) {
  const { t, san } = useI18n();
  const describe = useVerdictText();
  const [entry, setEntry] = useState<TableEntry | null | 'loading'>('loading');
  const [verdict, setVerdict] = useState<Verdict | null>(null);
  const from = previous?.fen;
  const move = previous?.san;

  useEffect(() => {
    let alive = true;
    setEntry('loading');
    setVerdict(null);
    // Espera a pessoa parar de passar lances antes de consultar.
    const timer = window.setTimeout(() => {
      if (!over) void probe(fen).then((found) => alive && setEntry(found));
      if (from && move) void probe(from).then((found) => alive && setVerdict(found && judgeMove(found, move)));
    }, 200);
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [fen, from, move, over]);

  const turn = fen.split(' ')[1] === 'b' ? 'b' : 'w';
  const known = entry !== 'loading' && entry !== null ? entry : null;
  const winner = known?.result === 'win' ? turn : turn === 'w' ? 'b' : 'w';

  return (
    <section className="engine" aria-label={t('table.title')}>
      <h2 className="tablebase__title">{t('table.title')}</h2>
      {!over && entry === 'loading' && <p className="field__note">{t('table.loading')}</p>}
      {!over && entry === null && <p className="field__note">{t('table.offline')}</p>}
      {!over && known && (
        <p className="engine__status">
          {known.result === 'draw' ? t('table.result.draw') : t('table.result.win', { side: t(`side.${winner}`) })}
          {known.mate !== null && `, ${t('table.mate', { n: known.mate })}`}
        </p>
      )}
      {verdict && (
        <p className={`feedback feedback--${verdict.kept ? (verdict.before === 'loss' ? 'info' : 'right') : 'wrong'}`} role="status">
          {describe(verdict)}
        </p>
      )}
      {!over && known && known.moves.length > 0 && (
        <ul className="tablebase__moves">
          {known.moves.map((item) => (
            <li key={item.san}>
              <button type="button" className="tablebase__move" onClick={() => onPlay(item.san)}>
                <strong>{san(item.san)}</strong> {t(`table.move.${item.result}`)}
              </button>
            </li>
          ))}
        </ul>
      )}
      <p className="fineprint">{t('table.note')}</p>
    </section>
  );
}
