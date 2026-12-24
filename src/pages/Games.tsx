import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { countOf, fillDigests, filterGames, outcomeOf, rhythmOfGame, type GameFilter } from '../analysis/digest';
import { MOVE_CLASSES } from '../analysis/review';
import { analysisQueue, useAnalysisQueue } from '../analysis/runner';
import { botName } from '../bots/names';
import { gameKey, parsePgn, splitPgn } from '../chess/pgn';
import { ClassIcon } from '../components/ClassIcon';
import { GameCard } from '../components/GameCard';
import { keepGamesFilter } from '../components/gamesReturn';
import { ImportPanel } from '../components/ImportPanel';
import { useI18n, type I18n } from '../i18n';
import { listGames, saveGame, updateGame, type SavedGame } from '../storage/games';
import { useProfile } from '../storage/profile';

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

/** Quando a partida importada foi jogada (cabeçalho "AAAA.MM.DD"), para ela entrar no lugar certo da lista. */
export function playedAt(date: string | undefined): number | null {
  const parts = /^(\d{4})\.(\d{2})\.(\d{2})$/.exec(date ?? '');
  if (!parts) return null;
  const at = new Date(Number(parts[1]), Number(parts[2]) - 1, Number(parts[3]), 12).getTime();
  return at <= Date.now() ? at : null;
}

/** Lê um texto com uma ou mais partidas e guarda as válidas. */
async function importPgn(text: string, mine: ReadonlySet<string>): Promise<{ added: SavedGame[]; existing: number; failed: number }> {
  const added: SavedGame[] = [];
  let existing = 0;
  let failed = 0;
  const library = await listGames();
  const known = (key: string, white: string, black: string, plies: number) =>
    [...added, ...library].some((game) => {
      // Ler um PGN custa caro: só confere os lances de quem já bate no resto.
      if (game.plies !== plies || game.white !== white || game.black !== black) return false;
      try {
        return gameKey(parsePgn(game.pgn)) === key;
      } catch {
        return false;
      }
    });
  const now = Date.now();
  for (const [index, part] of splitPgn(text).entries()) {
    try {
      const game = parsePgn(part);
      const header = (key: string) => {
        const value = game.headers[key];
        return value && value !== '?' ? value : undefined;
      };
      // Chess960, Atomic e outras variantes têm outras regras: a análise sairia errada.
      if (!/^(standard|chess|normal|from position)?$/i.test(header('Variant') ?? '')) throw new Error('variant');
      const [white, black] = [header('White') ?? '?', header('Black') ?? '?'];
      if (known(gameKey(game), white, black, game.moves.length)) {
        existing++;
        continue;
      }
      const [isWhite, isBlack] = [mine.has(white.toLowerCase()), mine.has(black.toLowerCase())];
      const saved: SavedGame = {
        id: `import-${now}-${index}`,
        // Vale o dia em que foi jogada. No mesmo dia, ou sem data, a primeira do arquivo fica em cima.
        createdAt: (playedAt(header('Date')) ?? now) - index,
        source: 'import',
        white,
        black,
        userColor: isWhite === isBlack ? undefined : isWhite ? 'w' : 'b',
        result: header('Result') ?? '*',
        pgn: game.pgn,
        plies: game.moves.length,
        date: header('Date'),
        event: header('Event'),
      };
      await saveGame(saved);
      added.push(saved);
    } catch {
      failed++;
    }
  }
  return { added, existing, failed };
}

const PAGE = 24;
const OUTCOMES = ['win', 'draw', 'loss'] as const;
const RHYTHMS = ['bullet', 'blitz', 'rapid', 'classical', 'daily'] as const;

export function Games() {
  const i18n = useI18n();
  const { t, tx, count } = i18n;
  const profile = useProfile();
  const queue = useAnalysisQueue();
  const [games, setGames] = useState<SavedGame[] | null>(null);
  const [importing, setImporting] = useState(false);
  // Só no celular: lá os filtros ficam recolhidos para a lista aparecer logo.
  const [open, setOpen] = useState(false);
  const [limit, setLimit] = useState(PAGE);
  const [message, setMessage] = useState<{ kind: 'ok' | 'error'; text: string; analyze?: string[]; /** partidas em que falta saber quem é a pessoa, e os nomes que aparecem nelas */ who?: { ids: string[]; names: string[] } } | null>(null);
  // Os filtros ficam no endereço: abrir uma partida e voltar mantém a lista como estava.
  const [params, setParams] = useSearchParams();
  const search = params.toString();
  useEffect(() => keepGamesFilter(search && `?${search}`), [search]);
  const get = (key: string) => params.get(key) ?? '';
  const filter: GameFilter = { text: get('busca'), outcome: get('fim'), source: get('de'), rhythm: get('ritmo'), kind: get('lance'), sort: get('ordem') };
  const filtering = Boolean(filter.text || filter.outcome || filter.source || filter.rhythm || filter.kind);
  const set = (key: string, value: string) => {
    setLimit(PAGE);
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        if (value) next.set(key, value);
        else next.delete(key);
        return next;
      },
      { replace: true },
    );
  };

  const refresh = useCallback(() => {
    listGames().then(setGames, () => setGames([]));
  }, []);
  useEffect(refresh, [refresh, queue.version]);

  // Partidas guardadas antes dos cartões existirem ganham o resumo na primeira visita.
  const loaded = games !== null;
  useEffect(() => {
    if (!loaded) return;
    const controller = new AbortController();
    void listGames().then((list) => fillDigests(list, refresh, controller.signal));
    return () => controller.abort();
  }, [loaded, queue.version, refresh, message]);

  const runPgnImport = async (source: string) => {
    const mine = new Set([profile.name, profile.chesscom, profile.lichess].map((name) => name.trim().toLowerCase()).filter(Boolean));
    const { added, existing, failed } = await importPgn(source, mine);
    if (added.length === 0 && existing === 0) {
      setMessage({ kind: 'error', text: t('games.importNothing') });
      return false;
    }
    const parts = added.length > 0 ? [count('games.imported', added.length)] : [];
    if (existing > 0) parts.push(count('import.existing', existing));
    if (failed > 0) parts.push(count('games.importFailed', failed));
    const unknown = added.filter((game) => !game.userColor);
    const seen = new Map<string, number>();
    for (const name of unknown.flatMap((game) => [game.white, game.black])) if (name !== '?') seen.set(name, (seen.get(name) ?? 0) + 1);
    const names = [...seen].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([name]) => name);
    setMessage({ kind: 'ok', text: parts.join(' '), analyze: added.map((game) => game.id), who: names.length > 0 ? { ids: unknown.map((game) => game.id), names } : undefined });
    setImporting(false);
    refresh();
    return true;
  };

  const claim = async (name: string | null) => {
    if (!message?.who) return;
    const { ids } = message.who;
    setMessage({ ...message, who: undefined });
    for (const game of games ?? []) {
      if (name && ids.includes(game.id) && (game.white === name) !== (game.black === name)) await updateGame(game.id, (latest) => ({ ...latest, userColor: game.white === name ? 'w' : 'b' }));
    }
    refresh();
  };

  const list = games ?? [];
  const known = useMemo(() => new Set(list.map((game) => game.id)), [games]); // eslint-disable-line react-hooks/exhaustive-deps
  const missing = list.filter((game) => !game.accuracy && game.plies >= 10);
  const sources = [...new Set(list.map((game) => game.source))];
  const rhythms = RHYTHMS.filter((rhythm) => list.some((game) => rhythmOfGame(game) === rhythm));
  const shown = filterGames(list, filter, (game) => {
    const names = playerNames(game, i18n);
    return [names.white, names.black, game.digest?.opening ? tx(game.digest.opening) : '', game.event ?? ''];
  });
  const total = (outcome: (typeof OUTCOMES)[number]) => shown.filter((game) => outcomeOf(game) === outcome).length;
  const queued = queue.pending.length + (queue.current ? 1 : 0);
  const kinds = MOVE_CLASSES.map((kind) => [kind, list.filter((game) => countOf(game, kind) > 0).length] as const).filter(([, n]) => n > 0);

  const select = (key: string, label: string, value: string, all: string, options: ReadonlyArray<readonly [string, string]>) => (
    <label className="filtro">
      <span>{label}</span>
      <select value={value} onChange={(event) => set(key, event.target.value)}>
        <option value="">{all}</option>
        {options.map(([id, text]) => (
          <option key={id} value={id}>
            {text}
          </option>
        ))}
      </select>
    </label>
  );

  return (
    <div className="page">
      <header className="page__header">
        <h1 className="page__title">{t('games.title')}</h1>
        <div className="actions">
          {!importing && (
            <button type="button" className="btn btn--primary" onClick={() => (setImporting(true), setMessage(null))}>
              {t('import.title')}
            </button>
          )}
          <Link className="btn" to="/analise">
            {t('board.title')}
          </Link>
        </div>
      </header>

      {importing && (
        <ImportPanel
          known={known}
          onClose={() => setImporting(false)}
          onPgn={runPgnImport}
          onDone={(summary) => {
            setMessage({ kind: 'ok', text: count('import.added', summary.added.length), analyze: summary.added });
            setImporting(false);
            refresh();
          }}
        />
      )}

      {message && (
        <div className={`notice notice--${message.kind}`} role="status">
          <p>{message.text}</p>
          {message.who && (
            <div className="actions">
              <p>{t('games.who')}</p>
              {message.who.names.map((name) => (
                <button key={name} type="button" className="btn" onClick={() => void claim(name)}>
                  {name}
                </button>
              ))}
              <button type="button" className="btn btn--quiet" onClick={() => void claim(null)}>
                {t('games.whoNone')}
              </button>
            </div>
          )}
          {!message.who && message.analyze && message.analyze.length > 0 && queued === 0 && (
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

      {queued === 0 && Object.values(queue.failed).includes('engine') && (
        <div className="callout" role="alert">
          <p>{t('games.failed')}</p>
          <button type="button" className="btn" onClick={() => analysisQueue.retry()}>
            {t('retry.again')}
          </button>
        </div>
      )}

      {games !== null && games.length === 0 && !importing && <p className="empty">{t('games.empty')}</p>}

      {list.length > 0 && (
        <>
          <div className={`filtros${open ? ' filtros--abertos' : ''}`} role="search">
            <label className="filtro filtro--busca">
              <span>{t('games.search')}</span>
              <input type="search" className="input" value={filter.text} onChange={(event) => set('busca', event.target.value)} placeholder={t('games.searchHint')} />
            </label>
            <button type="button" className="btn filtros__botao" aria-expanded={open} onClick={() => setOpen(!open)}>
              {t('games.filters')}
            </button>
            {select('fim', t('games.outcome'), filter.outcome, t('games.any'), OUTCOMES.map((value) => [value, t(`games.outcome.${value}`)]))}
            {sources.length > 1 && select('de', t('games.from'), filter.source, t('games.any'), sources.map((value) => [value, t(`games.source.${value}`)]))}
            {rhythms.length > 1 && select('ritmo', t('setup.time'), filter.rhythm, t('games.any'), rhythms.map((value) => [value, t(`time.${value}`)]))}
            {select('ordem', t('games.sort'), filter.sort, t('games.sort.new'), [
              ['old', t('games.sort.old')],
              ['accuracy', t('games.sort.accuracy')],
              ...(filter.kind ? [['moves', t('games.sort.moves')] as const] : []),
            ])}
          </div>

          {kinds.length > 0 && (
            <div className="tipos" role="group" aria-label={t('games.withMoves')}>
              <span className="tipos__rotulo">{t('games.withMoves')}</span>
              {kinds.map(([kind, n]) => (
                <button key={kind} type="button" className="tipo" aria-pressed={filter.kind === kind} onClick={() => set('lance', filter.kind === kind ? '' : kind)}>
                  <ClassIcon kind={kind} /> {t(`class.${kind}`)} <small>{n}</small>
                </button>
              ))}
            </div>
          )}

          <div className="saldo">
            <p>
              <strong>{count('games.count', shown.length)}</strong> {t('games.balance', { win: total('win'), draw: total('draw'), loss: total('loss') })}
            </p>
            {filtering && (
              <button type="button" className="linkbtn" onClick={() => setParams({}, { replace: true })}>
                {t('games.clear')}
              </button>
            )}
            {missing.length > 0 && queued === 0 && (
              <button type="button" className="linkbtn" onClick={() => analysisQueue.enqueue(missing.slice(0, 50).map((game) => game.id))}>
                {t('games.analyzeMissing', { n: Math.min(50, missing.length) })}
              </button>
            )}
          </div>

          {shown.length === 0 && <p className="empty">{t(filter.kind && missing.length > 0 ? 'games.noneAnalyzed' : 'games.none')}</p>}
          <ul className="partidas">
            {shown.slice(0, limit).map((game) => (
              <GameCard key={game.id} game={game} waiting={queue.pending.includes(game.id) || queue.current?.gameId === game.id} onAnalyze={() => analysisQueue.enqueue([game.id])} />
            ))}
          </ul>
          {shown.length > limit && (
            <button type="button" className="btn partidas__mais" onClick={() => setLimit(limit + PAGE)}>
              {t('games.more', { n: Math.min(PAGE, shown.length - limit) })}
            </button>
          )}
        </>
      )}
    </div>
  );
}
