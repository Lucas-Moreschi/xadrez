import { useEffect, useState, useSyncExternalStore } from 'react';
import { Link } from 'react-router-dom';
import { api, ApiError, apiJson, getSession, getStatus, onSessionChange, setSession, signIn, type ServerStatus, type Session } from '../account/api';
import { adoptDevice, lastSync, onSync, otherOwner, syncNow, unsent, wipeDevice } from '../account/sync';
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
  /** entrou, mas o aparelho tem dados de outra conta: falta decidir o que fazer com eles */
  const [conflict, setConflict] = useState<{ session: Session; owner: string; unsent: number } | null>(null);
  /** saindo: quantas mudanças não chegaram à conta (null: ainda não pediu para sair) */
  const [leaving, setLeaving] = useState<{ unsent: number } | null>(null);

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
      const owner = otherOwner(reply.name);
      if (owner) setConflict({ session: reply, owner, unsent: await unsent() });
      else setSession(reply);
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

  // Entrada de quem já estava com a sessão aberta antes de o app separar as contas.
  useEffect(() => {
    const owner = session && otherOwner(session.name);
    if (session && owner) void unsent().then((n) => setConflict({ session, owner, unsent: n }));
  }, [session]);

  const leave = async () => {
    setBusy(true);
    // Última chance de mandar o que falta antes de perguntar.
    // Duas rodadas: o que chega de outro aparelho na primeira só é dado como entregue na segunda.
    for (let i = 0; i < 2; i++) await syncNow().catch(() => undefined);
    setLeaving({ unsent: await unsent() });
    setBusy(false);
  };
  const logout = () => void api('logout', { method: 'POST' }).catch(() => undefined);
  /** Limpa o aparelho e abre a conta escolhida (ou nenhuma). Recarrega para nada antigo ficar na memória. */
  const clean = async (next: Session | null) => {
    setBusy(true);
    try {
      await wipeDevice();
      if (next) setSession(next);
      window.location.hash = '#/conta';
      window.location.reload();
    } catch {
      setError('server');
      setBusy(false);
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

      {conflict && (
        <div className="notice" role="alert">
          <p>{t('account.conflict', { owner: conflict.owner, name: conflict.session.name })}</p>
          {conflict.unsent > 0 && <p>{t('account.unsentOf', { n: conflict.unsent, owner: conflict.owner })}</p>}
          <div className="actions">
            <button type="button" className="btn btn--primary" disabled={busy} onClick={() => void clean(conflict.session)}>
              {t('account.conflictClean', { owner: conflict.owner })}
            </button>
            <button
              type="button"
              className="btn"
              disabled={busy}
              onClick={() => {
                adoptDevice(conflict.session.name);
                setSession(conflict.session);
                setConflict(null);
              }}
            >
              {t('account.conflictMerge')}
            </button>
            <button type="button" className="btn btn--quiet" disabled={busy} onClick={() => (setSession(null), setConflict(null))}>
              {t('account.cancel')}
            </button>
          </div>
        </div>
      )}

      {status !== 'offline' && !session && !conflict && (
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

      {session && !conflict && (
        <>
          <p className="lede">{t('account.hello', { name: session.name })}</p>
          <div className="actions">
            <button type="button" className="btn btn--primary" onClick={() => void sync()} disabled={syncState === 'busy'}>
              {t(syncState === 'busy' ? 'account.syncing' : 'account.sync')}
            </button>
            <button
              type="button"
              className="btn"
              disabled={busy}
              onClick={() => void leave()}
            >
              {t('account.logout')}
            </button>
          </div>
          {leaving && (
            <div className="notice" role="alert">
              <p>{t('account.leave')}</p>
              {leaving.unsent > 0 && <p>{t('account.unsent', { n: leaving.unsent })}</p>}
              <div className="actions">
                <button type="button" className="btn btn--primary" disabled={busy} onClick={() => (logout(), setSession(null), setLeaving(null))}>
                  {t('account.leaveKeep')}
                </button>
                <button type="button" className="btn btn--danger" disabled={busy} onClick={() => (logout(), void clean(null))}>
                  {t('account.leaveClean')}
                </button>
                <button type="button" className="btn btn--quiet" disabled={busy} onClick={() => setLeaving(null)}>
                  {t('account.cancel')}
                </button>
              </div>
            </div>
          )}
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
