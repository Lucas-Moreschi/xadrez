import { useState, type FormEvent } from 'react';
import { ApiError, changePassword, deleteAccount, logoutOthers, newRecoveryCode, type ServerStatus } from '../account/api';
import { useI18n, type MessageKey } from '../i18n';

const KNOWN = ['badLogin', 'badName', 'badPassword', 'weakPassword', 'badPasswordNow', 'badCode', 'badInvite', 'nameTaken', 'tooManyAttempts', 'accountBusy', 'full', 'offline', 'local'];
/** O texto de um erro do servidor; o que a pessoa não resolve vira "tente de novo". */
export const accountError = (failure: unknown): MessageKey => {
  const code = failure instanceof ApiError ? failure.code : 'server';
  return `account.error.${KNOWN.includes(code) ? code : 'server'}` as MessageKey;
};

/** O código de recuperação, na única vez em que ele aparece. */
export function RecoveryCode({ code, onDone }: { code: string; onDone: () => void }) {
  const { t } = useI18n();
  const [copied, setCopied] = useState(false);
  return (
    <section className="notice account__card" role="alertdialog" aria-label={t('account.yourCode')}>
      <h2 className="themes__title">{t('account.yourCode')}</h2>
      <p className="account__code">{code}</p>
      <p>{t('account.yourCodeHelp')}</p>
      <div className="actions">
        <button type="button" className="btn btn--primary" onClick={onDone}>
          {t('account.codeSaved')}
        </button>
        <button type="button" className="btn" onClick={() => void navigator.clipboard?.writeText(code).then(() => setCopied(true), () => undefined)}>
          {t(copied ? 'account.copied' : 'account.copy')}
        </button>
      </div>
    </section>
  );
}

type Task = 'password' | 'code' | 'delete';
interface Props {
  name: string;
  status: ServerStatus | null;
  /** algo mudou no servidor: vale perguntar de novo como a conta está */
  onChange: () => void;
  onCode: (code: string) => void;
  onDeleted: () => void;
}

/** Senha, código de recuperação, outros aparelhos e fim da conta. */
export function AccountSafety({ name, status, onChange, onCode, onDeleted }: Props) {
  const { t, count } = useI18n();
  const [task, setTask] = useState<Task | null>(null);
  const [password, setPassword] = useState('');
  const [next, setNext] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<MessageKey | null>(null);
  const [done, setDone] = useState<MessageKey | null>(null);
  const hasCode = status?.recovery;

  const open = (which: Task | null) => {
    setTask(which);
    setPassword('');
    setNext('');
    setError(null);
    setDone(null);
  };
  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await work();
      onChange();
    } catch (failure) {
      setError(accountError(failure));
    } finally {
      setBusy(false);
    }
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    void run(async () => {
      if (task === 'password') {
        await changePassword(name, password, next);
        open(null);
        setDone('account.passwordChanged');
      } else if (task === 'code') {
        const code = await newRecoveryCode(name, password);
        open(null);
        onCode(code);
      } else {
        await deleteAccount(name, password);
        onDeleted();
      }
    });
  };

  const titles = { password: 'account.changePassword', code: hasCode ? 'account.replaceCode' : 'account.newCode', delete: 'account.delete' } as const;
  const devices = status?.devices ?? 1;
  return (
    <section className="themes">
      <h2 className="themes__title">{t('account.safety')}</h2>
      {hasCode === false && <p className="notice">{t('account.needCode')}</p>}
      {task ? (
        <form className="setup account__form" onSubmit={submit}>
          <h3>{t(titles[task])}</h3>
          {task === 'password' && <p className="field__note">{t('account.changePasswordHelp')}</p>}
          {task === 'code' && hasCode && <p className="field__note">{t('account.replaceCodeHelp')}</p>}
          {task === 'delete' && <p className="notice notice--error">{t('account.deleteHelp')}</p>}
          {/* para o gerenciador de senhas saber de quem é a senha */}
          <input type="text" name="username" value={name} autoComplete="username" readOnly hidden />
          <label className="field" htmlFor="account-current">
            <span>{t('account.currentPassword')}</span>
            <input id="account-current" className="input" type="password" value={password} autoComplete="current-password" required autoFocus onChange={(event) => setPassword(event.target.value)} />
          </label>
          {task === 'password' && (
            <label className="field" htmlFor="account-next">
              <span>{t('account.newPassword')}</span>
              <input id="account-next" className="input" type="password" value={next} autoComplete="new-password" minLength={8} required onChange={(event) => setNext(event.target.value)} />
              <span className="field__note">{t('account.passwordHelp')}</span>
            </label>
          )}
          {error && (
            <p className="notice notice--error" role="alert">
              {t(error)}
            </p>
          )}
          <div className="actions">
            <button type="submit" className={`btn ${task === 'delete' ? 'btn--danger' : 'btn--primary'}`} disabled={busy}>
              {t(task === 'delete' ? 'account.deleteDo' : titles[task])}
            </button>
            <button type="button" className="btn" disabled={busy} onClick={() => open(null)}>
              {t('account.cancel')}
            </button>
          </div>
        </form>
      ) : (
        <>
          <p className="field__note">{count('account.devices', devices)}</p>
          <div className="actions">
            <button type="button" className={`btn${hasCode === false ? ' btn--primary' : ''}`} onClick={() => open('code')}>
              {t(titles.code)}
            </button>
            <button type="button" className="btn" onClick={() => open('password')}>
              {t('account.changePassword')}
            </button>
            {devices > 1 && (
              <button type="button" className="btn" disabled={busy} onClick={() => void run(async () => (await logoutOthers(), setDone('account.othersOut')))}>
                {t('account.logoutOthers')}
              </button>
            )}
            <button type="button" className="btn btn--quiet-danger" onClick={() => open('delete')}>
              {t('account.delete')}
            </button>
          </div>
          {error && (
            <p className="notice notice--error" role="alert">
              {t(error)}
            </p>
          )}
          <p className="field__note" role="status">
            {done && t(done)}
          </p>
        </>
      )}
    </section>
  );
}
