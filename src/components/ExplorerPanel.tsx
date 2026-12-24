import { useEffect, useMemo, useState } from 'react';
import type { Side } from '../chess/clock';
import { bandFor, bandLabel, BOOK_BANDS, BOOK_PLIES, bookStats, ExplorerError, fetchMasters, loadBook, loadOwnIndex, ownStats, type ExplorerProblem, type MoveStat, type OwnIndex } from '../explore/explorer';
import { useI18n } from '../i18n';
import { useProfile } from '../storage/profile';
import { Meter } from './Meter';

type Source = 'masters' | 'level' | 'own';
const SOURCES: Source[] = ['masters', 'level', 'own'];

interface Props {
  fen: string;
  /** lances desde a posição inicial, ou null se a linha começou de uma posição montada */
  moves: readonly string[] | null;
  orientation: Side;
  onPlay: (san: string) => void;
}

function ResultBar({ results, games }: { results: NonNullable<MoveStat['results']>; games: number }) {
  const { t } = useI18n();
  const percent = (n: number) => Math.round((n / games) * 100);
  const parts = [
    ['white', percent(results.white)],
    ['draws', percent(results.draws)],
    ['black', percent(results.black)],
  ] as const;
  return (
    <span className="resultbar" role="img" aria-label={parts.map(([key, n]) => t(`explore.${key}`, { n })).join(', ')}>
      {parts.map(([key, n]) => n > 0 && (
        <span key={key} className={`resultbar__${key}`} style={{ flexGrow: n }}>
          {n >= 18 ? `${n}%` : ''}
        </span>
      ))}
    </span>
  );
}

/** O que se joga na posição do tabuleiro: mestres, jogadores do nível da pessoa e ela mesma. */
export function ExplorerPanel({ fen, moves, orientation, onPlay }: Props) {
  const { t, san, lang } = useI18n();
  const profile = useProfile();
  const mine = profile.siteRatings?.blitz ?? (profile.bots.blitz.n > 0 ? profile.bots.blitz.r : profile.puzzle.n > 0 ? profile.puzzle.r : 500);
  const myBand = bandFor(mine);
  const [source, setSource] = useState<Source>('masters');
  const [band, setBand] = useState<number | null>(null);
  const [side, setSide] = useState<Side>(orientation);
  const [own, setOwn] = useState<OwnIndex | null>(null);
  const [state, setState] = useState<{ stats: MoveStat[] | null; problem: ExplorerProblem | null }>({ stats: null, problem: null });
  const level = band ?? myBand;
  const line = moves?.join(' ') ?? null;

  useEffect(() => setSide(orientation), [orientation]);

  useEffect(() => {
    if (source !== 'own' || own) return;
    let alive = true;
    void loadOwnIndex().then((index) => alive && setOwn(index));
    return () => {
      alive = false;
    };
  }, [source, own]);

  useEffect(() => {
    if (source === 'own') return;
    setState({ stats: null, problem: null });
    const controller = new AbortController();
    const done = (stats: MoveStat[]) => !controller.signal.aborted && setState({ stats, problem: null });
    const fail = (error: unknown) => !controller.signal.aborted && setState({ stats: null, problem: error instanceof ExplorerError ? error.kind : 'offline' });
    if (source === 'level') {
      loadBook(level).then((book) => done(line === null ? [] : bookStats(book, line ? line.split(' ') : [])), fail);
      return () => controller.abort();
    }
    // Espera a pessoa parar de passar lances antes de consultar o Lichess.
    const timer = window.setTimeout(() => void fetchMasters(fen, controller.signal).then(done, fail), 250);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [source, fen, level, line]);

  const stats = useMemo(() => (source === 'own' ? own && ownStats(own, side, fen) : state.stats), [source, own, side, fen, state.stats]);
  const problem = source === 'own' ? null : state.problem;
  const total = stats?.reduce((sum, stat) => sum + stat.games, 0) ?? 0;
  const compact = new Intl.NumberFormat(lang, { notation: 'compact', maximumFractionDigits: 1 });

  return (
    <div className="explorer">
      <fieldset className="field">
        <legend className="visually-hidden">{t('explore.source')}</legend>
        <div className="segmented segmented--fill">
          {SOURCES.map((value) => (
            <label key={value} className="segmented__option">
              <input type="radio" name="explore-source" checked={source === value} onChange={() => setSource(value)} />
              <span>{t(`explore.${value}`)}</span>
            </label>
          ))}
        </div>
      </fieldset>
      {source === 'level' && (
        <label className="engine__lines explorer__option">
          {t('explore.band')}
          <select value={level} onChange={(event) => setBand(Number(event.target.value))}>
            {BOOK_BANDS.map((value) => (
              <option key={value} value={value}>
                {t(value === myBand ? 'explore.bandMine' : 'explore.bandOption', { n: bandLabel(value) })}
              </option>
            ))}
          </select>
        </label>
      )}
      {source === 'own' && (
        <div className="chips" role="radiogroup" aria-label={t('explore.own')}>
          {(['w', 'b'] as const).map((value) => (
            <label key={value} className="chip">
              <input type="radio" name="explore-side" checked={side === value} onChange={() => setSide(value)} />
              <span>{t(value === 'w' ? 'explore.asWhite' : 'explore.asBlack')}</span>
            </label>
          ))}
        </div>
      )}

      {problem && (
        <p className="notice" role="status">
          {t(`explore.problem.${problem}`)}
        </p>
      )}
      {!problem && !stats && <p className="field__note">{t('explore.loading')}</p>}
      {stats?.length === 0 && (
        <p className="field__note">{source === 'level' && (moves === null || moves.length >= BOOK_PLIES) ? t('explore.beyond') : t(`explore.empty.${source}`)}</p>
      )}
      {stats && stats.length > 0 && (
        <table className="explorer__table">
          <thead>
            <tr>
              <th scope="col">{t('explore.move')}</th>
              <th scope="col">{t('explore.games')}</th>
              <th scope="col">{t(source === 'level' ? 'explore.share' : 'explore.results')}</th>
            </tr>
          </thead>
          <tbody>
            {stats.map((stat) => {
              const share = Math.round((stat.games / total) * 100);
              return (
                <tr key={stat.san}>
                  <td>
                    <button type="button" className="explorer__move" onClick={() => onPlay(stat.san)}>
                      {san(stat.san)}
                    </button>
                  </td>
                  <td>{compact.format(stat.games)}</td>
                  <td>
                    {stat.results ? (
                      <ResultBar results={stat.results} games={stat.games} />
                    ) : (
                      <span className="explorer__share">
                        <Meter value={share} label={`${share}%`} />
                        {share}%
                      </span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      <p className="fineprint">{t(`explore.note.${source}`)}</p>
    </div>
  );
}
