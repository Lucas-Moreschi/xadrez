import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ApiError, getStatus, type ServerStatus } from '../account/api';
import type { GameAnalysis, GameReview } from '../analysis/review';
import type { ParsedGame } from '../chess/pgn';
import { moveNumberOf } from '../chess/position';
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
  /** a resposta parou antes do fim */
  cut?: boolean;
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

/** Muda quando as respostas guardadas deixam de valer. As da primeira versão podiam estar cortadas e não sabiam de que lado a pessoa jogou. */
const ANSWERS = 2;

/** Rating aproximado do jogador, para o treinador ajustar o vocabulário. */
function playerRating(profile: ReturnType<typeof useProfile>, game: SavedGame): number | undefined {
  if (game.userColor) {
    const fromGame = game.userColor === 'w' ? game.whiteElo : game.blackElo;
    if (fromGame && game.source === 'chesscom') return fromGame;
  }
  const { siteRatings: site, bots, untimed, puzzle } = profile;
  return site?.blitz ?? site?.rapid ?? [bots.blitz, bots.rapid, untimed].find((own) => own && own.n >= 5)?.r ?? (puzzle.n >= 10 ? puzzle.r : undefined);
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
  /** o botão só some no próximo desenho da tela: dois toques rápidos fariam (e gastariam) dois pedidos */
  const working = useRef(false);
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
    if (working.current) return;
    working.current = true;
    setError(null);
    const id = nextId.current++;
    const add: Entry[] = [];
    if (fromQuestion) add.push({ id: nextId.current++, title: fromQuestion, fromUser: true, text: '', pending: false, ply });
    add.push({ id, title, fromUser: false, text: '', pending: true, ply: fromQuestion ? ply : undefined });
    setEntries((list) => [...list, ...add]);
    const update = (text: string, pending: boolean, cut = false) =>
      setEntries((list) => list.map((entry) => (entry.id === id ? { ...entry, text, pending, cut } : entry)));

    const work = new AbortController();
    controller.current = work;
    setBusy(true);
    try {
      const cached = cacheKey ? await getData<string>('coach', cacheKey).catch(() => undefined) : undefined;
      if (cached) return update(cached, false);
      const { text, end } = await askCoach(request, (full) => update(full, true), work.signal);
      if (!text || end === 'refused') throw new ApiError(502, 'upstream');
      update(text, false, end === 'cut');
      // Só a resposta inteira fica guardada; a cortada pode ser pedida de novo.
      if (cacheKey && end === 'done') await putData('coach', cacheKey, text).catch(() => undefined);
      refreshStatus();
    } catch (failure) {
      const stopped = work.signal.aborted;
      setEntries((list) =>
        list.flatMap((entry) => {
          if (entry.id !== id) return [entry];
          // Parado pelo usuário: fica o que já chegou. Erro: a resposta vazia some.
          return entry.text && stopped ? [{ ...entry, pending: false, cut: true }] : [];
        }),
      );
      if (!stopped) setError(failure instanceof ApiError ? failure.code : 'other');
    } finally {
      working.current = false;
      setBusy(false);
    }
  };

  const rating = playerRating(profile, game);
  const move = ply > 0 ? review.moves[ply - 1] : null;
  const turn = moveNumberOf(parsed.startFen, ply);
  const moveLabel = move ? `${turn.number}${turn.side === 'w' ? '.' : '…'} ${san(move.san)}` : '';

  const explainMove = () =>
    move &&
    run(
      t('coach.aboutMove', { move: moveLabel }),
      { kind: 'move', lang, rating, facts: moveFacts(parsed, analysis, review, ply, game.userColor) },
      `${game.id}:${analysis.depth}:${ply}:${lang}:${ANSWERS}`,
    );

  const summarize = () =>
    run(
      t('coach.aboutGame'),
      { kind: 'game', lang, rating, facts: gameFacts(game, parsed, analysis, review) },
      `${game.id}:${analysis.depth}:game:${lang}:${ANSWERS}`,
    );

  const ask = () => {
    const text = question.trim();
    if (!text || working.current) return;
    setQuestion('');
    // A conversa anterior só vale como contexto se foi sobre esta mesma posição.
    const history = entries
      .filter((entry) => entry.ply === ply && entry.text + (entry.fromUser ? entry.title : '') !== '')
      .map((entry) => ({ role: entry.fromUser ? ('user' as const) : ('assistant' as const), text: entry.fromUser ? entry.title : entry.text }));
    void run('', { kind: 'question', lang, rating, facts: positionFacts(parsed, analysis, review, ply, game.userColor), question: text, history }, null, text);
  };

  const off = status?.coach === 'noKey';
  const needLogin = status !== null && status.hosted && !status.user;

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
                {entry.cut && <p className="field__note">{t('coach.cut')}</p>}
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

      {off || needLogin ? (
        <p className="notice">
          {t(off ? 'coach.off' : 'coach.error.login')}{' '}
          {!off && (
            <Link className="linkbtn" to="/conta">
              {t('coach.signIn')}
            </Link>
          )}
        </p>
      ) : (
        <>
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
              aria-describedby="coach-privacy"
            />
            <button type="submit" className="btn" disabled={busy || question.trim() === ''}>
              {t('coach.ask')}
            </button>
          </form>
          <p className="fineprint" id="coach-privacy">
            {t('coach.privacy')}
          </p>
        </>
      )}

      <p className="fineprint">
        {status?.coach === 'mock' ? `${t('coach.mock')} ` : ''}
        {left !== null && status?.coach === 'ready' ? `${t('coach.left', { n: left })} ` : ''}
        {t('coach.note')}
      </p>
    </section>
  );
}
