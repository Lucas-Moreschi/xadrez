import { useEffect, useState, useSyncExternalStore } from 'react';
import { Link } from 'react-router-dom';
import { api, ApiError, apiJson, getSession, getStatus, onSessionChange, setSession, signIn, type ServerStatus, type Session } from '../account/api';
import { lastSync, onSync, syncNow } from '../account/sync';
import { useI18n, type MessageKey } from '../i18n';
import type { Rating } from '../storage/profile';

interface Player {
  name: string;
  puzzle: Rating | null;
  bots: Record<string, Rating> | null;
  streak: number;
  lessons: number;
}

const KNOWN = ['badLogin', 'badName', 'badPassword', 'badInvite', 'nameTaken', 'tooManyAttempts', 'offline'];
let cached: Session | null = null;
const readSession = () => {
  const next = getSession();
  if (next?.token !== cached?.token) cached = next;
  return cached;
};

/** Conta: entrar ou criar, sincronizar entre aparelhos e ver o ranking do grupo. */
export default function AccountPage() {
  const { t, lang } = useI18n();
  const session = useSyncExternalStore(onSessionChange, readSession);
  const [status, setStatus] = useState<ServerStatus | 'offline' | null>(null);
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [form, setForm] = useState({ name: '', password: '', invite: '' });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [syncState, setSyncState] = useState<'idle' | 'busy' | { sent: number; received: number } | 'error'>('idle');
  const [players, setPlayers] = useState<Player[] | null>(null);
  const [rounds, setRounds] = useState(0);

  useEffect(() => onSync(() => setRounds((n) => n + 1)), []);

  useEffect(() => {
    getStatus().then(setStatus, () => setStatus('offline'));
  }, [session]);

  useEffect(() => {
    if (!session) return setPlayers(null);
    apiJson<{ players: Player[] }>('ranking').then((reply) => setPlayers(reply.players), () => setPlayers([]));
  }, [session, rounds]);

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      const reply = await signIn(mode, form);
      setSession(reply);
      setForm({ name: '', password: '', invite: '' });
    } catch (failure) {
      const code = failure instanceof ApiError ? failure.code : 'server';
      setError(KNOWN.includes(code) ? code : 'server');
    } finally {
      setBusy(false);
    }
  };

  const sync = async () => {
    setSyncState('busy');
    try {
      setSyncState(await syncNow());
    } catch {
      setSyncState('error');
    }
  };

  const synced = lastSync();
  const sorted = [...(players ?? [])].sort((a, b) => (b.puzzle?.r ?? 0) - (a.puzzle?.r ?? 0));

  return (
    <div className="page page--narrow">
      <Link className="backlink" to="/perfil">
        ‹ {t('profile.title')}
      </Link>
      <header className="page__header">
        <h1 className="page__title">{t('account.title')}</h1>
      </header>

      {status === 'offline' && <p className="notice">{t('account.offline')}</p>}

      {status !== 'offline' && !session && (
        <form
          className="setup account__form"
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          <p className="lede">{t('account.intro')}</p>
          <div className="segmented">
            {(['login', 'register'] as const).map((value) => (
              <label key={value} className="segmented__option">
                <input type="radio" name="account-mode" checked={mode === value} onChange={() => { setMode(value); setError(null); }} />
                <span>{t(`account.${value}`)}</span>
              </label>
            ))}
          </div>
          <label className="field" htmlFor="account-name">
            <span>{t('account.name')}</span>
            <input id="account-name" className="input" value={form.name} autoComplete="username" required onChange={(event) => setForm({ ...form, name: event.target.value })} />
          </label>
          <label className="field" htmlFor="account-password">
            <span>{t('account.password')}</span>
            <input
              id="account-password"
              className="input"
              type="password"
              value={form.password}
              autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
              minLength={mode === 'register' ? 8 : undefined}
              required
              onChange={(event) => setForm({ ...form, password: event.target.value })}
            />
            {mode === 'register' && <span className="field__note">{t('account.passwordHelp')}</span>}
          </label>
          {mode === 'register' && status !== null && status.hosted && (
            <label className="field" htmlFor="account-invite">
              <span>{t('account.invite')}</span>
              <input id="account-invite" className="input" value={form.invite} autoComplete="off" required onChange={(event) => setForm({ ...form, invite: event.target.value })} />
              <span className="field__note">{t('account.inviteHelp')}</span>
            </label>
          )}
          {error && (
            <p className="notice notice--error" role="alert">
              {t(`account.error.${error}` as MessageKey)}
            </p>
          )}
          <button type="submit" className="btn btn--primary btn--large" disabled={busy}>
            {t(`account.submit.${mode}`)}
          </button>
        </form>
      )}

      {session && (
        <>
          <p className="lede">{t('account.hello', { name: session.name })}</p>
          <div className="actions">
            <button type="button" className="btn btn--primary" onClick={() => void sync()} disabled={syncState === 'busy'}>
              {t(syncState === 'busy' ? 'account.syncing' : 'account.sync')}
            </button>
            <button
              type="button"
              className="btn"
              onClick={() => {
                void api('logout', { method: 'POST' }).catch(() => undefined);
                setSession(null);
              }}
            >
              {t('account.logout')}
            </button>
          </div>
          <p className="field__note" role="status">
            {syncState === 'error'
              ? t('account.error.offline')
              : typeof syncState === 'object'
                ? t('account.synced', syncState)
                : synced
                  ? t('account.lastSync', { date: new Date(synced).toLocaleString(lang) })
                  : t('account.neverSynced')}
          </p>

          <section className="themes">
            <h2 className="themes__title">{t('ranking.title')}</h2>
            {sorted.length === 0 ? (
              <p className="field__note">{t('ranking.empty')}</p>
            ) : (
              <table className="table">
                <thead>
                  <tr>
                    <th>{t('ranking.player')}</th>
                    <th>{t('ranking.puzzles')}</th>
                    <th>{t('ranking.bots')}</th>
                    <th>{t('ranking.lessons')}</th>
                    <th>{t('ranking.streak')}</th>
                  </tr>
                </thead>
                <tbody>
                  {sorted.map((player) => (
                    <tr key={player.name} className={player.name === session.name ? 'table__me' : undefined}>
                      <td>{player.name}</td>
                      <td>{player.puzzle?.n ? player.puzzle.r : '–'}</td>
                      <td>{player.bots?.blitz?.n ? player.bots.blitz.r : '–'}</td>
                      <td>{player.lessons}</td>
                      <td>{player.streak}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>
        </>
      )}
    </div>
  );
}
