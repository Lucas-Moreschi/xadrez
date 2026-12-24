import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ImportError, importFromSite, type Site } from '../analysis/importers';
import { analysisQueue, useAnalysisQueue } from '../analysis/runner';
import { botName } from '../bots/names';
import { parsePgn, splitPgn } from '../chess/pgn';
import { useI18n, type I18n } from '../i18n';
import { listGames, saveGame, type GameSource, type SavedGame } from '../storage/games';
import { updateProfile, useProfile } from '../storage/profile';

export function resultLabel(result: string): string {
  if (result === '1-0') return '1–0';
  if (result === '0-1') return '0–1';
  if (result === '1/2-1/2') return '½–½';
  return '*';
}

/** Nomes dos jogadores. Nas partidas contra o bot eles seguem o idioma atual, não o do dia em que foi jogada. */
export function playerNames(game: SavedGame, i18n: I18n): { white: string; black: string } {
  if (game.source !== 'bot' || !game.userColor) return { white: game.white, black: game.black };
  const you = i18n.t('play.you');
  const bot = botName(game, i18n);
  return game.userColor === 'w' ? { white: you, black: bot } : { white: bot, black: you };
}

export function gameDate(game: SavedGame, lang: string): string {
  const format = new Intl.DateTimeFormat(lang === 'pt' ? 'pt-BR' : 'en', { dateStyle: 'medium' });
  if (game.source !== 'import') return format.format(game.createdAt);
  // Partida importada: vale a data em que foi jogada (cabeçalho do PGN, "AAAA.MM.DD"), se estiver completa.
  const parts = /^(\d{4})\.(\d{2})\.(\d{2})$/.exec(game.date ?? '');
  if (parts) return format.format(new Date(Number(parts[1]), Number(parts[2]) - 1, Number(parts[3])));
  return game.date?.replace(/[.?]+$/, '') || format.format(game.createdAt);
}

/** Lê um texto com uma ou mais partidas e guarda as válidas. */
async function importPgn(text: string): Promise<{ imported: number; failed: number }> {
  let imported = 0;
  let failed = 0;
  const now = Date.now();
  for (const [index, part] of splitPgn(text).entries()) {
    try {
      const game = parsePgn(part);
      const header = (key: string) => {
        const value = game.headers[key];
        return value && value !== '?' ? value : undefined;
      };
      await saveGame({
        id: `import-${now}-${index}`,
        // Mantém a ordem do arquivo: a primeira partida fica no topo da lista.
        createdAt: now - index,
        source: 'import',
        white: header('White') ?? '?',
        black: header('Black') ?? '?',
        result: header('Result') ?? '*',
        pgn: game.pgn,
        plies: game.moves.length,
        date: header('Date'),
        event: header('Event'),
      });
      imported++;
    } catch {
      failed++;
    }
  }
  return { imported, failed };
}

const COUNTS = [10, 25, 50];
const SITE_NAME: Record<Site, string> = { chesscom: 'Chess.com', lichess: 'Lichess' };
type Filter = 'all' | GameSource;

export function Games() {
  const i18n = useI18n();
  const { t, count, lang } = i18n;
  const profile = useProfile();
  const queue = useAnalysisQueue();
  const [games, setGames] = useState<SavedGame[] | null>(null);
  const [form, setForm] = useState<'none' | 'site' | 'pgn'>('none');
  const [text, setText] = useState('');
  const [site, setSite] = useState<Site>('chesscom');
  const [username, setUsername] = useState<string | null>(null);
  const [howMany, setHowMany] = useState(25);
  const [busy, setBusy] = useState(false);
  const [filter, setFilter] = useState<Filter>('all');
  const [message, setMessage] = useState<{ kind: 'ok' | 'error'; text: string; analyze?: string[] } | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  const refresh = useCallback(() => {
    listGames().then(setGames, () => setGames([]));
  }, []);
  useEffect(refresh, [refresh, queue.version]);

  const user = username ?? profile[site];

  const runPgnImport = async (source: string) => {
    const { imported, failed } = await importPgn(source);
    if (imported === 0) {
      setMessage({ kind: 'error', text: t('games.importNothing') });
      return;
    }
    const parts = [count('games.imported', imported)];
    if (failed > 0) parts.push(count('games.importFailed', failed));
    setMessage({ kind: 'ok', text: parts.join(' ') });
    setText('');
    setForm('none');
    refresh();
  };

  const runSiteImport = async () => {
    setBusy(true);
    setMessage(null);
    try {
      const summary = await importFromSite(site, user, howMany);
      await updateProfile({ [site]: user.trim() });
      const parts = [count('import.added', summary.added.length)];
      if (summary.existing > 0) parts.push(count('import.existing', summary.existing));
      setMessage({ kind: 'ok', text: parts.join(' '), analyze: summary.added });
      setForm('none');
      setUsername(null);
      refresh();
    } catch (error) {
      const kind = error instanceof ImportError ? error.kind : 'network';
      setMessage({
        kind: 'error',
        text:
          kind === 'notFound'
            ? t('import.notFound', { site: SITE_NAME[site] })
            : kind === 'empty'
              ? t('import.empty')
              : t('import.failed'),
      });
    } finally {
      setBusy(false);
    }
  };

  const missing = (games ?? []).filter((game) => !game.accuracy && game.plies >= 10);
  const sources = [...new Set((games ?? []).map((game) => game.source))];
  const shown = (games ?? []).filter((game) => filter === 'all' || game.source === filter);
  const queued = queue.pending.length + (queue.current ? 1 : 0);

  return (
    <div className="page">
      <header className="page__header">
        <h1 className="page__title">{t('games.title')}</h1>
        <Link className="btn" to="/analise">
          {t('board.title')}
        </Link>
      </header>

      {form === 'none' && (
        <div className="actions">
          <button type="button" className="btn btn--primary" onClick={() => setForm('site')}>
            {t('import.site')}
          </button>
          <button type="button" className="btn" onClick={() => setForm('pgn')}>
            {t('games.import')}
          </button>
          {missing.length > 0 && queued === 0 && (
            <button type="button" className="btn" onClick={() => analysisQueue.enqueue(missing.slice(0, 50).map((g) => g.id))}>
              {t('games.analyzeMissing', { n: Math.min(50, missing.length) })}
            </button>
          )}
        </div>
      )}

      {form === 'site' && (
        <form
          className="import"
          onSubmit={(event) => {
            event.preventDefault();
            void runSiteImport();
          }}
        >
          <p className="import__help">{t('import.help')}</p>
          <div className="segmented">
            {(['chesscom', 'lichess'] as const).map((value) => (
              <label key={value} className="segmented__option">
                <input type="radio" name="site" checked={site === value} onChange={() => (setSite(value), setUsername(null))} />
                <span>{SITE_NAME[value]}</span>
              </label>
            ))}
          </div>
          <div className="field">
            <label htmlFor="site-user">{t('import.username')}</label>
            <input
              id="site-user"
              className="input"
              value={user}
              onChange={(event) => setUsername(event.target.value)}
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
            />
          </div>
          <fieldset className="field">
            <legend>{t('import.howMany')}</legend>
            <div className="segmented">
              {COUNTS.map((value) => (
                <label key={value} className="segmented__option">
                  <input type="radio" name="count" checked={howMany === value} onChange={() => setHowMany(value)} />
                  <span>{t('import.last', { n: value })}</span>
                </label>
              ))}
            </div>
          </fieldset>
          <div className="import__actions">
            <button type="submit" className="btn btn--primary" disabled={busy || user.trim() === ''}>
              {t(busy ? 'import.fetching' : 'import.fetch')}
            </button>
            <button type="button" className="btn btn--quiet" onClick={() => setForm('none')}>
              {t('games.importCancel')}
            </button>
          </div>
        </form>
      )}

      {form === 'pgn' && (
        <form
          className="import"
          onSubmit={(event) => {
            event.preventDefault();
            void runPgnImport(text);
          }}
        >
          <label htmlFor="pgn-text">{t('games.importHelp')}</label>
          <textarea
            id="pgn-text"
            value={text}
            onChange={(event) => setText(event.target.value)}
            placeholder={t('games.importPlaceholder')}
            rows={8}
            spellCheck={false}
          />
          <div className="import__actions">
            <button type="submit" className="btn btn--primary" disabled={text.trim() === ''}>
              {t('games.importDo')}
            </button>
            <button type="button" className="btn" onClick={() => fileInput.current?.click()}>
              {t('games.importFile')}
            </button>
            <button type="button" className="btn btn--quiet" onClick={() => setForm('none')}>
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
                if (file) await runPgnImport(await file.text());
              }}
            />
          </div>
        </form>
      )}

      {message && (
        <div className={`notice notice--${message.kind}`} role="status">
          <p>{message.text}</p>
          {message.analyze && message.analyze.length > 0 && queued === 0 && (
            <button
              type="button"
              className="btn"
              onClick={() => {
                analysisQueue.enqueue(message.analyze!);
                setMessage(null);
              }}
            >
              {t('import.analyzeNew')}
            </button>
          )}
        </div>
      )}

      {queued > 0 && (
        <div className="callout" role="status">
          <p>{count('games.queue', queued)}</p>
          <progress className="meter" value={queue.current?.done ?? 0} max={queue.current?.total || 1} />
          <button type="button" className="btn btn--quiet" onClick={() => analysisQueue.cancel()}>
            {t('review.cancel')}
          </button>
        </div>
      )}

      {games !== null && games.length === 0 && <p className="empty">{t('games.empty')}</p>}

      {sources.length > 1 && (
        <div className="chips" role="group" aria-label={t('games.filter')}>
          {(['all', ...sources] as Filter[]).map((value) => (
            <label key={value} className="chip">
              <input type="radio" name="filter" checked={filter === value} onChange={() => setFilter(value)} />
              <span>{t(`games.source.${value}`)}</span>
            </label>
          ))}
        </div>
      )}

      {shown.length > 0 && (
        <ul className="gamelist">
          {shown.map((game) => {
            const names = playerNames(game, i18n);
            const elo = (value?: number) => (value ? ` (${value})` : '');
            return (
              <li key={game.id}>
                <Link to={`/partidas/${game.id}`} className="gamelist__item">
                  <span className="gamelist__result">{resultLabel(game.result)}</span>
                  <span className="gamelist__players">
                    <span className={game.userColor === 'w' ? 'gamelist__me' : undefined}>
                      {names.white}
                      {elo(game.whiteElo)}
                    </span>
                    <span className={game.userColor === 'b' ? 'gamelist__me' : undefined}>
                      {names.black}
                      {elo(game.blackElo)}
                    </span>
                  </span>
                  <span className="gamelist__meta">
                    <span>
                      {gameDate(game, lang)}
                      {game.timeClass ? `, ${t(`time.${game.timeClass}`)}` : ''}
                    </span>
                    <span>
                      {game.accuracy
                        ? t('games.accuracy', { w: game.accuracy.w.toFixed(0), b: game.accuracy.b.toFixed(0) })
                        : count('games.moves', Math.ceil(game.plies / 2))}
                    </span>
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
