import { useEffect, useState, useSyncExternalStore } from 'react';
import { Link } from 'react-router-dom';
import { apiJson, closeSession, endedSession, getSession, getStatus, onSessionChange, recoverAccount, setSession, signIn, type ServerStatus, type Session } from '../account/api';
import { adoptDevice, lastSync, onSync, otherOwner, releaseDevice, syncNow, unsent, wipeDevice, type SyncResult } from '../account/sync';
import { AccountSafety, accountError, RecoveryCode } from '../components/AccountSafety';
import { useI18n, type MessageKey } from '../i18n';
import { downloadBackup } from '../storage/backup';
import { updateProfile, useProfile, type Rating } from '../storage/profile';
import '../styles/conta.css';

interface Player {
  name: string;
  puzzle: Rating | null;
  bots: Record<string, Rating | null> | null;
  streak: number;
  lessons: number;
}

let cached: Session | null = null;
const readSession = () => {
  const next = getSession();
  if (next?.token !== cached?.token) cached = next;
  return cached;
};

type Mode = 'login' | 'register' | 'recover';
const EMPTY = { name: '', password: '', invite: '', code: '' };

/** Conta: entrar ou criar, sincronizar entre aparelhos e ver o ranking do grupo. */
export default function AccountPage() {
  const { t, lang, count } = useI18n();
  const profile = useProfile();
  const session = useSyncExternalStore(onSessionChange, readSession);
  const ended = useSyncExternalStore(onSessionChange, endedSession);
  const [status, setStatus] = useState<ServerStatus | 'offline' | null>(null);
  const [asked, setAsked] = useState(0);
  const [mode, setMode] = useState<Mode>('login');
  const [form, setForm] = useState(EMPTY);
  const [error, setError] = useState<MessageKey | null>(null);
  const [busy, setBusy] = useState(false);
  const [syncState, setSyncState] = useState<'idle' | 'busy' | SyncResult | { error: MessageKey }>('idle');
  const [players, setPlayers] = useState<Player[] | 'failed' | null>(null);
  const [rounds, setRounds] = useState(0);
  /** quantas mudanças ainda não chegaram à conta (null: não dá para saber) */
  const [waiting, setWaiting] = useState<number | null>(0);
  /** código de recuperação recém-criado: aparece antes de qualquer outra coisa */
  const [code, setCode] = useState<string | null>(null);
  const [deleted, setDeleted] = useState(false);
  /** entrou, mas o aparelho tem dados de outra conta: falta decidir o que fazer com eles */
  const [conflict, setConflict] = useState<{ session: Session; owner: string; unsent: number | null } | null>(null);
  /** saindo: quantas mudanças não chegaram à conta */
  const [leaving, setLeaving] = useState<{ unsent: number | null } | null>(null);

  useEffect(() => onSync(() => setRounds((n) => n + 1)), []);
  useEffect(() => void unsent().then(setWaiting, () => setWaiting(null)), [session, rounds]);

  useEffect(() => {
    let alive = true;
    getStatus().then((reply) => alive && setStatus(reply), () => alive && setStatus('offline'));
    return () => void (alive = false);
  }, [session, asked]);

  useEffect(() => {
    if (!session) return setPlayers(null);
    let alive = true;
    apiJson<{ players: Player[] }>('ranking').then((reply) => alive && setPlayers(reply.players), () => alive && setPlayers('failed'));
    return () => void (alive = false);
  }, [session, rounds]);

  const go = (next: Mode) => {
    setMode(next);
    setError(null);
  };

  const submit = async () => {
    setBusy(true);
    setError(null);
    setDeleted(false);
    try {
      const reply = mode === 'recover' ? await recoverAccount(form.name, form.code, form.password) : await signIn(mode, form);
      if (reply.recovery) setCode(reply.recovery);
      const owner = otherOwner(reply.name);
      if (owner) setConflict({ session: reply, owner, unsent: await unsent() });
      else setSession(reply);
      setForm(EMPTY);
      setMode('login');
    } catch (failure) {
      setError(accountError(failure));
    } finally {
      setBusy(false);
    }
  };

  const sync = async () => {
    setSyncState('busy');
    try {
      setSyncState(await syncNow());
    } catch (failure) {
      setSyncState({ error: accountError(failure) });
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
    await syncNow().catch(() => undefined);
    // Se a sessão caiu nesta tentativa, já saiu: não há o que perguntar.
    if (getSession()) setLeaving({ unsent: await unsent().catch(() => null) });
    setBusy(false);
  };
  /** Limpa o aparelho e abre a conta escolhida (ou nenhuma). Recarrega para nada antigo ficar na memória. */
  const clean = async (next: Session | null, warned: number | null) => {
    setBusy(true);
    setError(null);
    try {
      // Algo mudou depois do aviso (outra aba, por exemplo): mostra o número certo antes de apagar.
      const left = await unsent();
      if (left !== 0 && warned !== null && (left === null || left > warned)) {
        setLeaving((now) => now && { unsent: left });
        setConflict((now) => now && { ...now, unsent: left });
        setBusy(false);
        return;
      }
      const old = next ? null : session;
      await wipeDevice();
      closeSession(old);
      if (next) setSession(next);
      window.location.hash = '#/conta';
      window.location.reload();
    } catch {
      setError('account.error.local');
      setBusy(false);
    }
  };
  const keepAndLeave = () => {
    setSession(null);
    closeSession(session);
    setLeaving(null);
  };
  const cancelConflict = () => {
    if (!conflict) return;
    setSession(null);
    closeSession(conflict.session);
    setConflict(null);
  };

  /** O que se perde ao apagar daqui, e a chance de guardar antes. */
  const losing = (n: number | null) => n !== 0 && <p>{n === null ? t('account.unsentUnknown') : count('account.unsent', n)}</p>;
  const saveFirst = (n: number | null) =>
    n !== 0 && (
      <button type="button" className="btn" disabled={busy} onClick={() => void downloadBackup().catch(() => setError('account.error.server'))}>
        {t('account.backupFirst')}
      </button>
    );

  const synced = lastSync();
  const list = Array.isArray(players) ? players : [];
  const sorted = [...list].sort((a, b) => (b.puzzle?.n ? b.puzzle.r : 0) - (a.puzzle?.n ? a.puzzle.r : 0));
  const server = status === 'offline' ? null : status;

  return (
    <div className="page page--narrow">
      <Link className="backlink" to="/perfil">
        ‹ {t('profile.title')}
      </Link>
      <header className="page__header">
        <h1 className="page__title">{t('account.title')}</h1>
      </header>

      {status === 'offline' && <p className="notice">{t('account.offline')}</p>}
      {ended && !session && <p className="notice">{t('account.ended', { name: ended })}</p>}
      {deleted && !session && (
        <p className="notice" role="status">
          {t('account.deleted')}
        </p>
      )}

      {code && <RecoveryCode code={code} onDone={() => (setCode(null), setAsked((n) => n + 1))} />}

      {conflict && !code && (
        <div className="notice account__card" role="alert">
          <p>{t('account.conflict', { owner: conflict.owner, name: conflict.session.name })}</p>
          {losing(conflict.unsent)}
          <div className="actions">
            <button
              type="button"
              className="btn btn--primary"
              disabled={busy}
              onClick={() =>
                void adoptDevice(conflict.session.name).then(
                  () => {
                    setSession(conflict.session);
                    setConflict(null);
                  },
                  () => setError('account.error.server'),
                )
              }
            >
              {t('account.conflictMerge')}
            </button>
            {saveFirst(conflict.unsent)}
            <button type="button" className={`btn${conflict.unsent === 0 ? '' : ' btn--danger'}`} disabled={busy} onClick={() => void clean(conflict.session, conflict.unsent)}>
              {t('account.conflictClean', { owner: conflict.owner })}
            </button>
            <button type="button" className="btn btn--quiet" disabled={busy} onClick={cancelConflict}>
              {t('account.cancel')}
            </button>
          </div>
        </div>
      )}

      {status !== 'offline' && !session && !conflict && !code && (
        <form
          className="setup account__form"
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          <p className="lede">{t(mode === 'recover' ? 'account.recoverIntro' : 'account.intro')}</p>
          {mode !== 'recover' && (
            <div className="segmented">
              {(['login', 'register'] as const).map((value) => (
                <label key={value} className="segmented__option">
                  <input type="radio" name="account-mode" checked={mode === value} onChange={() => go(value)} />
                  <span>{t(`account.${value}`)}</span>
                </label>
              ))}
            </div>
          )}
          <label className="field" htmlFor="account-name">
            <span>{t('account.name')}</span>
            <input id="account-name" className="input" value={form.name} autoComplete="username" autoCapitalize="none" spellCheck={false} required onChange={(event) => setForm({ ...form, name: event.target.value })} />
          </label>
          {mode === 'recover' && (
            <label className="field" htmlFor="account-code">
              <span>{t('account.code')}</span>
              <input id="account-code" className="input" value={form.code} autoComplete="off" autoCapitalize="characters" spellCheck={false} required onChange={(event) => setForm({ ...form, code: event.target.value })} />
              <span className="field__note">
                {t('account.codeHelp')} {t('account.noCode')}
              </span>
            </label>
          )}
          <label className="field" htmlFor="account-password">
            <span>{t(mode === 'recover' ? 'account.newPassword' : 'account.password')}</span>
            <input
              id="account-password"
              className="input"
              type="password"
              value={form.password}
              autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
              minLength={mode === 'login' ? undefined : 8}
              required
              onChange={(event) => setForm({ ...form, password: event.target.value })}
            />
            {mode !== 'login' && <span className="field__note">{t('account.passwordHelp')}</span>}
          </label>
          {mode === 'register' && server?.hosted && (
            <label className="field" htmlFor="account-invite">
              <span>{t('account.invite')}</span>
              <input id="account-invite" className="input" value={form.invite} autoComplete="off" required onChange={(event) => setForm({ ...form, invite: event.target.value })} />
              <span className="field__note">{t('account.inviteHelp')}</span>
            </label>
          )}
          {error && (
            <p className="notice notice--error" role="alert">
              {t(error)}
            </p>
          )}
          <button type="submit" className="btn btn--primary btn--large" disabled={busy}>
            {t(`account.submit.${mode}`)}
          </button>
          {mode !== 'register' && (
            <button type="button" className="linkbtn" onClick={() => go(mode === 'login' ? 'recover' : 'login')}>
              {t(mode === 'login' ? 'account.forgot' : 'account.backToLogin')}
            </button>
          )}
        </form>
      )}

      {conflict && error && (
        <p className="notice notice--error" role="alert">
          {t(error)}
        </p>
      )}

      {session && !conflict && !code && (
        <>
          <p className="lede">{t('account.hello', { name: session.name })}</p>
          <div className="actions">
            <button type="button" className="btn btn--primary" onClick={() => void sync()} disabled={syncState === 'busy'}>
              {t(syncState === 'busy' ? 'account.syncing' : 'account.sync')}
            </button>
            <button type="button" className="btn" disabled={busy} onClick={() => void leave()}>
              {t('account.logout')}
            </button>
          </div>
          {leaving && (
            <div className="notice account__card" role="alert">
              <p>{t('account.leave')}</p>
              {losing(leaving.unsent)}
              <div className="actions">
                <button type="button" className="btn btn--primary" disabled={busy} onClick={keepAndLeave}>
                  {t('account.leaveKeep')}
                </button>
                {saveFirst(leaving.unsent)}
                <button type="button" className={`btn${leaving.unsent === 0 ? '' : ' btn--danger'}`} disabled={busy} onClick={() => void clean(null, leaving.unsent)}>
                  {t(leaving.unsent === 0 ? 'account.leaveClean' : 'account.leaveLose')}
                </button>
                <button type="button" className="btn btn--quiet" disabled={busy} onClick={() => setLeaving(null)}>
                  {t('account.cancel')}
                </button>
              </div>
              {error && <p role="alert">{t(error)}</p>}
            </div>
          )}
          <p className="field__note" role="status">
            {typeof syncState === 'object' && 'error' in syncState
              ? t(syncState.error)
              : typeof syncState === 'object'
                ? t('account.synced', { sent: syncState.sent, received: syncState.received })
                : synced
                  ? t('account.lastSync', { date: new Date(synced).toLocaleString(lang) })
                  : t('account.neverSynced')}{' '}
            {typeof syncState === 'object' && 'tooBig' in syncState && syncState.tooBig > 0 ? count('account.tooBig', syncState.tooBig) : waiting ? count('account.waiting', waiting) : ''}
          </p>

          <section className="themes">
            <h2 className="themes__title">{t('ranking.title')}</h2>
            {players === 'failed' ? (
              <p className="field__note">{t('ranking.failed')}</p>
            ) : sorted.length === 0 ? (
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
            <label className="switch">
              <input type="checkbox" checked={profile.ranking !== false} onChange={(event) => void updateProfile({ ranking: event.target.checked }).then(sync)} />
              <span>{t('account.showInRanking')}</span>
            </label>
          </section>

          {server && (
            <AccountSafety
              name={session.name}
              status={server}
              onChange={() => setAsked((n) => n + 1)}
              onCode={setCode}
              onDeleted={() => {
                setSession(null);
                setDeleted(true);
                void releaseDevice().catch(() => undefined);
              }}
            />
          )}
        </>
      )}
    </div>
  );
}
