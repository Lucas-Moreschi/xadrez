import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ApiError, getStatus, type ServerStatus } from '../account/api';
import type { GameAnalysis, GameReview } from '../analysis/review';
import type { ParsedGame } from '../chess/pgn';
import { askCoach, type CoachRequest } from '../coach/client';
import { gameFacts, moveFacts, positionFacts } from '../coach/facts';
import { localizeMoves, useI18n, type MessageKey } from '../i18n';
import { getData, putData } from '../storage/data';
import type { SavedGame } from '../storage/games';
import { useProfile } from '../storage/profile';

export interface CoachPanelProps {
  game: SavedGame;
  parsed: ParsedGame;
  analysis: GameAnalysis;
  review: GameReview;
  ply: number;
}

interface Entry {
  id: number;
  /** título da resposta ("Sobre 12. Cf3") ou a pergunta feita */
  title: string;
  fromUser: boolean;
  text: string;
  pending: boolean;
  /** para perguntas: em que posição foi feita */
  ply?: number;
}

const ERRORS: Record<string, MessageKey> = {
  offline: 'coach.error.offline',
  noKey: 'coach.error.noKey',
  login: 'coach.error.login',
  daily: 'coach.error.daily',
  budget: 'coach.error.budget',
};

/** Rating aproximado do jogador, para o treinador ajustar o vocabulário. */
function playerRating(profile: ReturnType<typeof useProfile>, game: SavedGame): number | undefined {
  if (game.userColor) {
    const fromGame = game.userColor === 'w' ? game.whiteElo : game.blackElo;
    if (fromGame && game.source === 'chesscom') return fromGame;
  }
  return profile.siteRatings?.blitz ?? (profile.bots.blitz.n >= 5 ? profile.bots.blitz.r : undefined);
}

/** O treinador com IA, dentro da revisão de uma partida já analisada. */
export function CoachPanel({ game, parsed, analysis, review, ply }: CoachPanelProps) {
  const { t, lang, san } = useI18n();
  const profile = useProfile();
  const [entries, setEntries] = useState<Entry[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [question, setQuestion] = useState('');
  const [status, setStatus] = useState<ServerStatus | null>(null);
  const controller = useRef<AbortController | null>(null);
  const nextId = useRef(1);

  const refreshStatus = () => {
    getStatus().then(setStatus, () => setStatus(null));
  };
  useEffect(refreshStatus, []);
  useEffect(() => () => controller.current?.abort(), []);
  // Outra partida: conversa nova.
  useEffect(() => {
    controller.current?.abort();
    setEntries([]);
    setError(null);
  }, [game.id]);

  const run = async (title: string, request: CoachRequest, cacheKey: string | null, fromQuestion?: string) => {
    if (busy) return;
    setError(null);
    const id = nextId.current++;
    const add: Entry[] = [];
    if (fromQuestion) add.push({ id: nextId.current++, title: fromQuestion, fromUser: true, text: '', pending: false, ply });
    add.push({ id, title, fromUser: false, text: '', pending: true, ply: fromQuestion ? ply : undefined });
    setEntries((list) => [...list, ...add]);
    const update = (text: string, pending: boolean) =>
      setEntries((list) => list.map((entry) => (entry.id === id ? { ...entry, text, pending } : entry)));

    const cached = cacheKey ? await getData<string>('coach', cacheKey).catch(() => undefined) : undefined;
    if (cached) return update(cached, false);

    setBusy(true);
    controller.current = new AbortController();
    try {
      const text = await askCoach(request, (full) => update(full, true), controller.current.signal);
      update(text, false);
      if (cacheKey && text) await putData('coach', cacheKey, text);
      refreshStatus();
    } catch (failure) {
      const stopped = controller.current?.signal.aborted;
      setEntries((list) =>
        list.flatMap((entry) => {
          if (entry.id !== id) return [entry];
          // Parado pelo usuário: fica o que já chegou. Erro: a resposta vazia some.
          return entry.text && stopped ? [{ ...entry, pending: false }] : [];
        }),
      );
      if (!stopped) setError(failure instanceof ApiError ? failure.code : 'other');
    } finally {
      setBusy(false);
    }
  };

  const rating = playerRating(profile, game);
  const move = ply > 0 ? review.moves[ply - 1] : null;
  const moveLabel = move ? `${Math.ceil(ply / 2)}${ply % 2 === 1 ? '.' : '…'} ${san(move.san)}` : '';

  const explainMove = () =>
    move &&
    run(
      t('coach.aboutMove', { move: moveLabel }),
      { kind: 'move', lang, rating, facts: moveFacts(parsed, analysis, review, ply) },
      `${game.id}:${analysis.depth}:${ply}:${lang}`,
    );

  const summarize = () =>
    run(
      t('coach.aboutGame'),
      { kind: 'game', lang, rating, facts: gameFacts(game, parsed, analysis, review) },
      `${game.id}:${analysis.depth}:game:${lang}`,
    );

  const ask = () => {
    const text = question.trim();
    if (!text) return;
    setQuestion('');
    // A conversa anterior só vale como contexto se foi sobre esta mesma posição.
    const history = entries
      .filter((entry) => entry.ply === ply && entry.text + (entry.fromUser ? entry.title : '') !== '')
      .map((entry) => ({ role: entry.fromUser ? ('user' as const) : ('assistant' as const), text: entry.fromUser ? entry.title : entry.text }));
    void run('', { kind: 'question', lang, rating, facts: positionFacts(parsed, analysis, review, ply), question: text, history }, null, text);
  };

  const left = status?.budget ? Math.max(0, status.budget.dailyLimit - status.budget.usedToday) : null;

  return (
    <section className="coach" aria-label={t('coach.title')}>
      <h2 className="coach__title">{t('coach.title')}</h2>

      {entries.length > 0 && (
        <div className="coach__log" aria-live="polite">
          {entries.map((entry) =>
            entry.fromUser ? (
              <p key={entry.id} className="coach__question">
                <span className="coach__who">{t('coach.you')}</span> {entry.title}
              </p>
            ) : (
              <div key={entry.id} className="coach__answer">
                {entry.title && <p className="coach__about">{entry.title}</p>}
                <p>{entry.text ? localizeMoves(entry.text, lang) : t('coach.thinking')}</p>
              </div>
            ),
          )}
        </div>
      )}

      {error && (
        <p className="notice notice--error" role="alert">
          {t(ERRORS[error] ?? 'coach.error.other')}{' '}
          {error === 'login' && (
            <Link className="linkbtn" to="/conta">
              {t('coach.signIn')}
            </Link>
          )}
        </p>
      )}

      <div className="actions">
        {busy ? (
          <button type="button" className="btn" onClick={() => controller.current?.abort()}>
            {t('coach.stop')}
          </button>
        ) : (
          <>
            {move && (
              <button type="button" className="btn btn--primary" onClick={explainMove}>
                {t('coach.explainMove')}
              </button>
            )}
            <button type="button" className="btn" onClick={summarize}>
              {t('coach.summary')}
            </button>
          </>
        )}
      </div>

      <form
        className="coach__ask"
        onSubmit={(event) => {
          event.preventDefault();
          ask();
        }}
      >
        <label htmlFor="coach-question" className="visually-hidden">
          {t('coach.askLabel')}
        </label>
        <input
          id="coach-question"
          className="input"
          value={question}
          onChange={(event) => setQuestion(event.target.value)}
          placeholder={t('coach.askPlaceholder')}
          maxLength={500}
          autoComplete="off"
        />
        <button type="submit" className="btn" disabled={busy || question.trim() === ''}>
          {t('coach.ask')}
        </button>
      </form>

      <p className="fineprint">
        {status?.coach === 'mock' ? `${t('coach.mock')} ` : ''}
        {left !== null && status?.coach === 'ready' ? `${t('coach.left', { n: left })} ` : ''}
        {t('coach.note')}
      </p>
    </section>
  );
}
