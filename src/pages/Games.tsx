import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { countOf, fillDigests, filterGames, outcomeOf, rhythmOfGame, type GameFilter } from '../analysis/digest';
import { MOVE_CLASSES } from '../analysis/review';
import { analysisQueue, useAnalysisQueue } from '../analysis/runner';
import { botName } from '../bots/names';
import { parsePgn, splitPgn } from '../chess/pgn';
import { ClassIcon } from '../components/ClassIcon';
import { GameCard } from '../components/GameCard';
import { ImportPanel } from '../components/ImportPanel';
import { useI18n, type I18n } from '../i18n';
import { listGames, saveGame, type SavedGame } from '../storage/games';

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

const PAGE = 24;
const OUTCOMES = ['win', 'draw', 'loss'] as const;
const RHYTHMS = ['bullet', 'blitz', 'rapid', 'classical', 'daily'] as const;

export function Games() {
  const i18n = useI18n();
  const { t, tx, count } = i18n;
  const queue = useAnalysisQueue();
  const [games, setGames] = useState<SavedGame[] | null>(null);
  const [importing, setImporting] = useState(false);
  // Só no celular: lá os filtros ficam recolhidos para a lista aparecer logo.
  const [open, setOpen] = useState(false);
  const [limit, setLimit] = useState(PAGE);
  const [message, setMessage] = useState<{ kind: 'ok' | 'error'; text: string; analyze?: string[] } | null>(null);
  // Os filtros ficam no endereço: abrir uma partida e voltar mantém a lista como estava.
  const [params, setParams] = useSearchParams();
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
    const { imported, failed } = await importPgn(source);
    if (imported === 0) {
      setMessage({ kind: 'error', text: t('games.importNothing') });
      return false;
    }
    const parts = [count('games.imported', imported)];
    if (failed > 0) parts.push(count('games.importFailed', failed));
    setMessage({ kind: 'ok', text: parts.join(' ') });
    setImporting(false);
    refresh();
    return true;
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
