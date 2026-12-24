import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { fetchByLink, fetchChessCom, fetchLichess, findSame, ImportError, keepGames, parseGameLink, toSavedGame, type ImportSummary, type Site } from '../analysis/importers';
import { outcomeOf } from '../analysis/digest';
import { analysisQueue } from '../analysis/runner';
import { useI18n } from '../i18n';
import { gameDate, resultLabel } from '../pages/Games';
import { listGames, type SavedGame } from '../storage/games';
import { updateProfile, useProfile } from '../storage/profile';
import { Tabs } from './Tabs';

const SITE_NAME: Record<Site, string> = { chesscom: 'Chess.com', lichess: 'Lichess' };
const PAGE = 25;

/** Programas de xadrez antigos gravam PGN na codificação do Windows: lido como UTF-8, "José" viraria outra coisa. */
async function readText(file: File): Promise<string> {
  const bytes = await file.arrayBuffer();
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('windows-1252').decode(bytes);
  }
}

interface Props {
  /** partidas que já estão na lista */
  known: ReadonlySet<string>;
  onDone: (summary: ImportSummary) => void;
  onPgn: (text: string) => Promise<boolean>;
  onClose: () => void;
}

/** Trazer partidas: pelo link de uma, escolhendo na lista da conta, ou colando um PGN. */
export function ImportPanel({ known, onDone, onPgn, onClose }: Props) {
  const { t, lang, count } = useI18n();
  const profile = useProfile();
  const navigate = useNavigate();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [link, setLink] = useState('');
  const [owner, setOwner] = useState<string | null>(null);
  const [site, setSite] = useState<Site>('chesscom');
  const [username, setUsername] = useState<string | null>(null);
  const [found, setFound] = useState<{ games: SavedGame[]; asked: number; more: boolean; owned: ReadonlySet<string> } | null>(null);
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [text, setText] = useState('');
  const fileInput = useRef<HTMLInputElement>(null);
  const work = useRef<AbortController | null>(null);
  useEffect(() => () => work.current?.abort(), []);

  const target = parseGameLink(link);
  const user = username ?? profile[site];
  const ownerName = owner ?? profile.chesscom;

  const run = async (job: (signal: AbortSignal) => Promise<void>, where: Site) => {
    const controller = new AbortController();
    work.current = controller;
    setBusy(true);
    setError(null);
    try {
      await job(controller.signal);
    } catch (problem) {
      if (controller.signal.aborted) return;
      const kind = problem instanceof ImportError ? problem.kind : 'network';
      setError(kind === 'network' ? t('import.failed') : kind === 'notFound' ? t('import.notFound', { site: SITE_NAME[where] }) : t(`import.${kind}`));
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  };

  const byLink = () =>
    target &&
    run(async (signal) => {
      const remote = await fetchByLink(target, ownerName, signal);
      const game = toSavedGame(remote, target.site, profile[target.site]);
      if (!game) throw new ImportError('unsupported');
      signal.throwIfAborted();
      const { added, ids } = await keepGames([game]);
      if (added.length > 0 && game.plies > 0) analysisQueue.enqueue(added);
      navigate(`/partidas/${ids[0]}`);
    }, target.site);

  const search = (max: number) =>
    run(async (signal) => {
      const { games: remote, more } = await (site === 'chesscom' ? fetchChessCom : fetchLichess)(user, max, signal);
      if (remote.length === 0 && !more) throw new ImportError('empty');
      const games = remote.map((item) => toSavedGame(item, site, user)).filter((game): game is SavedGame => game !== null);
      const library = await listGames();
      const owned = new Set(games.filter((game) => findSame(library, game)).map((game) => game.id));
      signal.throwIfAborted();
      await updateProfile({ [site]: user.trim() });
      setFound({ games, asked: max, more, owned });
    }, site);

  const fresh = (found?.games ?? []).filter((game) => !known.has(game.id) && !found?.owned.has(game.id));
  const toggle = (id: string) =>
    setPicked((current) => {
      const next = new Set(current);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  const forget = () => {
    setFound(null);
    setPicked(new Set());
  };

  return (
    <section className="trazer" aria-label={t('import.title')}>
      <Tabs
        label={t('import.title')}
        keep
        tabs={[
          {
            id: 'link',
            label: t('import.tab.link'),
            content: (
              <form
                className="import"
                onSubmit={(event) => {
                  event.preventDefault();
                  void byLink();
                }}
              >
                <label htmlFor="import-link">{t('import.link')}</label>
                <input id="import-link" className="input import__link" inputMode="url" value={link} onChange={(event) => setLink(event.target.value)} placeholder="https://www.chess.com/game/live/…" autoComplete="off" spellCheck={false} />
                {link.trim() !== '' && !target && <p className="field__note">{t('import.badLink')}</p>}
                {target?.site === 'chesscom' && (
                  <div className="field">
                    <label htmlFor="import-owner">{t('import.owner')}</label>
                    <input id="import-owner" className="input" value={ownerName} onChange={(event) => setOwner(event.target.value)} autoComplete="off" autoCapitalize="none" spellCheck={false} />
                    <span className="field__note">{t('import.ownerHelp')}</span>
                  </div>
                )}
                <div className="import__actions">
                  <button type="submit" className="btn btn--primary" disabled={busy || !target || (target.site === 'chesscom' && ownerName.trim() === '')}>
                    {t(busy ? 'import.fetching' : 'import.byLink')}
                  </button>
                  <button type="button" className="btn btn--quiet" onClick={onClose}>
                    {t('games.importCancel')}
                  </button>
                </div>
              </form>
            ),
          },
          {
            id: 'pick',
            label: t('import.tab.pick'),
            content: (
              <form
                className="import"
                onSubmit={(event) => {
                  event.preventDefault();
                  forget();
                  void search(PAGE);
                }}
              >
                <div className="import__conta">
                  <div className="segmented">
                    {(['chesscom', 'lichess'] as const).map((value) => (
                      <label key={value} className="segmented__option">
                        <input type="radio" name="site" checked={site === value} onChange={() => (setSite(value), setUsername(null), forget())} />
                        <span>{SITE_NAME[value]}</span>
                      </label>
                    ))}
                  </div>
                  <input className="input" aria-label={t('import.username')} placeholder={t('import.username')} value={user} onChange={(event) => (setUsername(event.target.value), forget())} autoComplete="off" autoCapitalize="none" spellCheck={false} />
                  <button type="submit" className={found ? 'btn' : 'btn btn--primary'} disabled={busy || user.trim() === ''}>
                    {t(busy ? 'import.fetching' : 'import.fetch')}
                  </button>
                </div>
                <p className="import__help">{t('import.help')}</p>
                <label className="switch">
                  <input type="checkbox" checked={profile.autoImport !== false} onChange={(event) => void updateProfile({ autoImport: event.target.checked })} />
                  <span>{t('import.auto')}</span>
                </label>
                {found && (
                  <>
                    <ul className="escolher">
                      {found.games.map((game) => {
                        const had = known.has(game.id) || found.owned.has(game.id);
                        const outcome = outcomeOf(game);
                        const rival = game.userColor === 'b' ? 'w' : 'b';
                        const elo = rival === 'w' ? game.whiteElo : game.blackElo;
                        return (
                          <li key={game.id}>
                            <label>
                              <input type="checkbox" checked={had || picked.has(game.id)} disabled={had} onChange={() => toggle(game.id)} />
                              <span className={`partida__fim partida__fim--${outcome ?? 'sem'}`}>{outcome ? t(`games.outcome.${outcome}`) : resultLabel(game.result)}</span>
                              <strong>
                                {rival === 'w' ? game.white : game.black} {elo && <small>{elo}</small>}
                              </strong>
                              <span className="escolher__quando">
                                {had ? t('import.had') : [gameDate(game, lang), game.timeClass && t(`time.${game.timeClass}`)].filter(Boolean).join(', ')}
                              </span>
                            </label>
                          </li>
                        );
                      })}
                    </ul>
                    <div className="import__actions">
                      <button type="button" className="btn btn--primary" disabled={busy || picked.size === 0} onClick={() => void run(async () => onDone(await keepGames(found.games.filter((game) => picked.has(game.id)))), site)}>
                        {picked.size > 0 ? count('import.picked', picked.size) : t('import.pickSome')}
                      </button>
                      <button type="button" className="btn" disabled={fresh.length === 0} onClick={() => setPicked(picked.size === fresh.length ? new Set() : new Set(fresh.map((game) => game.id)))}>
                        {t(fresh.length > 0 && picked.size === fresh.length ? 'import.none' : 'import.all')}
                      </button>
                      <button type="button" className="btn" disabled={busy || !found.more} onClick={() => void search(found.asked + PAGE)}>
                        {t(found.more ? 'import.older' : 'import.noOlder')}
                      </button>
                    </div>
                  </>
                )}
                <button type="button" className="linkbtn" onClick={onClose}>
                  {t('games.importCancel')}
                </button>
              </form>
            ),
          },
          {
            id: 'pgn',
            label: t('import.tab.pgn'),
            content: (
              <form
                className="import"
                onSubmit={(event) => {
                  event.preventDefault();
                  void onPgn(text);
                }}
              >
                <label htmlFor="pgn-text">{t('games.importHelp')}</label>
                <textarea id="pgn-text" value={text} onChange={(event) => setText(event.target.value)} placeholder={t('games.importPlaceholder')} rows={6} spellCheck={false} />
                <div className="import__actions">
                  <button type="submit" className="btn btn--primary" disabled={text.trim() === ''}>
                    {t('games.importDo')}
                  </button>
                  <button type="button" className="btn" onClick={() => fileInput.current?.click()}>
                    {t('games.importFile')}
                  </button>
                  <button type="button" className="btn btn--quiet" onClick={onClose}>
                    {t('games.importCancel')}
                  </button>
                  <input
                    ref={fileInput}
                    type="file"
                    accept=".pgn,text/plain"
                    hidden
                    onChange={async (event) => {
                      const file = event.target.files?.[0];
                      event.target.value = '';
                      if (file) await onPgn(await readText(file));
                    }}
                  />
                </div>
              </form>
            ),
          },
        ]}
      />
      {error && (
        <p className="notice notice--error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
