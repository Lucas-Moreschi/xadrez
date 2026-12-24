import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { fetchSiteRatings } from '../account/siteRatings';
import { Avatar } from '../components/Avatar';
import { Tabs } from '../components/Tabs';
import { useI18n, type MessageKey } from '../i18n';
import { LEVELS } from '../learn/catalog';
import { getSession } from '../account/api';
import { downloadBackup, parseBackup, resetProgress, restoreBackup, type Backup } from '../storage/backup';
import { AVATAR_COLORS, AVATAR_PIECES, updateProfile, useProfile, type GoalRhythm } from '../storage/profile';
import '../styles/conta.css';

const RHYTHMS: GoalRhythm[] = ['bullet', 'blitz', 'rapid'];
const MINUTES = [15, 30, 60];

type Status = { kind: 'ok' | 'error'; text: string } | null;

function StatusLine({ status }: { status: Status }) {
  if (!status) return null;
  return (
    <p className={status.kind === 'error' ? 'notice notice--error' : 'field__note'} role={status.kind === 'error' ? 'alert' : 'status'}>
      {status.text}
    </p>
  );
}

/** Perfil: quem é o jogador, a meta e o ponto de partida, contas de outros sites e os dados guardados. */
export default function ProfilePage() {
  const { t, lang, count } = useI18n();
  const profile = useProfile();
  // O que está sendo digitado; null: ainda não mexeu, mostra o que está guardado.
  const [name, setName] = useState<string | null>(null);
  const [chesscom, setChesscom] = useState<string | null>(null);
  const [lichess, setLichess] = useState<string | null>(null);
  const [goal, setGoal] = useState<number | null>(null);
  const [siteStatus, setSiteStatus] = useState<Status>(null);
  const [dataStatus, setDataStatus] = useState<Status>(null);
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  /** cópia lida e conferida, esperando a pessoa confirmar */
  const [chosen, setChosen] = useState<Backup | null>(null);
  const file = useRef<HTMLInputElement>(null);

  const session = getSession();
  const target = goal ?? profile.goal.rating;

  const saveSites = async () => {
    const chess = (chesscom ?? profile.chesscom).trim();
    const li = (lichess ?? profile.lichess).trim();
    setBusy(true);
    setSiteStatus(null);
    try {
      await updateProfile({ lichess: li });
      if (!chess) {
        await updateProfile({ chesscom: '', siteRatings: undefined });
        setSiteStatus({ kind: 'ok', text: t('profile.saved') });
      } else {
        const siteRatings = await fetchSiteRatings(chess);
        await updateProfile({ chesscom: chess, siteRatings });
        setSiteStatus({ kind: 'ok', text: siteRatings.blitz ? t('profile.savedRatings', { n: siteRatings.blitz }) : t('profile.saved') });
      }
    } catch (error) {
      setSiteStatus({ kind: 'error', text: t((error as Error).message === 'notfound' ? 'evolve.notFound' : 'evolve.network') });
    } finally {
      setBusy(false);
    }
  };

  const download = async () => {
    setBusy(true);
    setDataStatus(null);
    try {
      await downloadBackup();
    } catch {
      setDataStatus({ kind: 'error', text: t('profile.failed') });
    } finally {
      setBusy(false);
    }
  };

  const choose = async (picked: File) => {
    setDataStatus(null);
    setConfirming(false);
    try {
      setChosen(parseBackup(await picked.text()));
    } catch {
      setChosen(null);
      setDataStatus({ kind: 'error', text: t('profile.invalid') });
    }
  };

  // As telas guardam progresso em memória; recarregar garante que todas leiam os dados novos.
  const restore = async (backup: Backup) => {
    setBusy(true);
    try {
      await restoreBackup(backup);
      setDataStatus({ kind: 'ok', text: t('profile.restored') });
      window.location.reload();
    } catch {
      setChosen(null);
      setDataStatus({ kind: 'error', text: t('profile.restoreFailed') });
      setBusy(false);
    }
  };

  const reset = async () => {
    setBusy(true);
    try {
      await resetProgress();
      window.location.reload();
    } catch {
      setDataStatus({ kind: 'error', text: t('profile.failed') });
      setBusy(false);
    }
  };

  return (
    <div className="page page--narrow page--abas">
      <header className="profile__header">
        <Avatar avatar={profile.avatar} size={88} />
        <h1 className="page__title">{(name ?? profile.name).trim() || t('profile.title')}</h1>
      </header>

      <Tabs
        label={t('profile.title')}
        tabs={[
          {
            id: 'you',
            label: t('profile.tab.you'),
            content: (
              <>
              <label className="field" htmlFor="profile-name">
                <strong>{t('profile.name')}</strong>
                <input
                  id="profile-name"
                  className="input"
                  value={name ?? profile.name}
                  maxLength={24}
                  autoComplete="nickname"
                  onChange={(event) => {
                    setName(event.target.value);
                    void updateProfile({ name: event.target.value.trim() });
                  }}
                />
                <span className="field__note">{t('profile.nameHelp')}</span>
              </label>

              <fieldset className="field">
                <legend>{t('profile.piece')}</legend>
                <div className="avatars">
                  {AVATAR_PIECES.map((piece) => (
                    <label key={piece} className="avatars__option">
                      <input type="radio" name="avatar-piece" checked={profile.avatar.piece === piece} aria-label={t(`profile.piece.${piece}`)} onChange={() => void updateProfile((now) => ({ avatar: { ...now.avatar, piece } }))} />
                      <Avatar avatar={{ ...profile.avatar, piece }} size={52} />
                    </label>
                  ))}
                </div>
              </fieldset>

              <fieldset className="field">
                <legend>{t('profile.color')}</legend>
                <div className="avatars">
                  {AVATAR_COLORS.map((color) => (
                    <label key={color} className="avatars__option">
                      <input type="radio" name="avatar-color" checked={profile.avatar.color === color} aria-label={t(`profile.color.${color}`)} onChange={() => void updateProfile((now) => ({ avatar: { ...now.avatar, color } }))} />
                      <Avatar avatar={{ ...profile.avatar, color }} size={52} />
                    </label>
                  ))}
                </div>
              </fieldset>
              </>
            ),
          },
          {
            id: 'study',
            label: t('profile.study'),
            content: (
              <>
              <section className="themes profile__section">
                <fieldset className="field">
                  <legend>{t('profile.goalRhythm')}</legend>
                  <div className="segmented">
                    {RHYTHMS.map((rhythm) => (
                      <label key={rhythm} className="segmented__option">
                        <input type="radio" name="goal-rhythm" checked={profile.goal.rhythm === rhythm} onChange={() => void updateProfile((now) => ({ goal: { ...now.goal, rhythm } }))} />
                        <span>{t(`time.${rhythm}`)}</span>
                      </label>
                    ))}
                  </div>
                </fieldset>
                <label className="field" htmlFor="goal-rating">
                  <span className="field__value">
                    {t('profile.goalRating')}: <strong>{target}</strong>
                  </span>
                  <input
                    id="goal-rating"
                    type="range"
                    min={600}
                    max={2400}
                    step={50}
                    value={target}
                    onChange={(event) => {
                      const rating = Number(event.target.value);
                      setGoal(rating);
                      void updateProfile((now) => ({ goal: { ...now.goal, rating } }));
                    }}
                  />
                </label>
                <fieldset className="field">
                  <legend>{t('home.time')}</legend>
                  <div className="segmented">
                    {MINUTES.map((minutes) => (
                      <label key={minutes} className="segmented__option">
                        <input type="radio" name="profile-minutes" checked={profile.minutesPerDay === minutes} onChange={() => void updateProfile({ minutesPerDay: minutes })} />
                        <span>{t('home.minutes', { n: minutes })}</span>
                      </label>
                    ))}
                  </div>
                </fieldset>
                <fieldset className="field">
                  <legend>{t('profile.level')}</legend>
                  <div className="chips">
                    {LEVELS.map((level) => (
                      <label key={level} className="chip" title={t(`learn.level.${level}.name` as MessageKey)}>
                        <input type="radio" name="profile-level" checked={profile.placedLevel === level} onChange={() => void updateProfile({ placedLevel: level })} />
                        <span>{t('profile.levelOption', { n: level })}</span>
                      </label>
                    ))}
                  </div>
                  <span className="field__note">{t('profile.levelHelp')}</span>
                  <div className="actions">
                    <Link className="btn" to="/aprender/nivelamento">
                      {t('profile.retake')}
                    </Link>
                  </div>
                </fieldset>
              </section>
              </>
            ),
          },
          {
            id: 'accounts',
            label: t('profile.tab.accounts'),
            content: (
              <>
              <section className="themes profile__section">
                <h2 className="themes__title">{t('profile.sites')}</h2>
                <p className="field__note">{t('profile.sitesHelp')}</p>
                <form
                  className="setup"
                  onSubmit={(event) => {
                    event.preventDefault();
                    void saveSites();
                  }}
                >
                  <label className="field" htmlFor="profile-chesscom">
                    <strong>{t('profile.chesscom')}</strong>
                    <input id="profile-chesscom" className="input" value={chesscom ?? profile.chesscom} autoComplete="off" spellCheck={false} onChange={(event) => setChesscom(event.target.value)} />
                  </label>
                  <label className="field" htmlFor="profile-lichess">
                    <strong>{t('profile.lichess')}</strong>
                    <input id="profile-lichess" className="input" value={lichess ?? profile.lichess} autoComplete="off" spellCheck={false} onChange={(event) => setLichess(event.target.value)} />
                  </label>
                  <StatusLine status={siteStatus} />
                  <div className="actions">
                    <button type="submit" className="btn btn--primary" disabled={busy}>
                      {t('profile.save')}
                    </button>
                    <Link className="btn" to="/partidas">
                      {t('profile.importGames')}
                    </Link>
                  </div>
                </form>
              </section>

              <section className="themes profile__section">
                <h2 className="themes__title">{t('profile.group')}</h2>
                <p className="field__note">{t('profile.groupHelp')}</p>
                <div className="actions">
                  <Link className="btn" to="/conta">
                    {t('profile.groupOpen')}
                  </Link>
                  <Link className="btn" to="/ajustes">
                    {t('profile.settings')}
                  </Link>
                </div>
              </section>
              </>
            ),
          },
          {
            id: 'data',
            label: t('profile.data'),
            content: (
              <>
              <section className="themes profile__section">
                <p className="field__note">{t('profile.dataHelp')}</p>
                <input
                  ref={file}
                  type="file"
                  accept="application/json,.json"
                  hidden
                  onChange={(event) => {
                    const picked = event.target.files?.[0];
                    event.target.value = '';
                    if (picked) void choose(picked);
                  }}
                />
                <div className="actions">
                  <button type="button" className="btn" disabled={busy} onClick={() => void download()}>
                    {t('profile.export')}
                  </button>
                  <button type="button" className="btn" disabled={busy} onClick={() => file.current?.click()}>
                    {t('profile.import')}
                  </button>
                  {!confirming && (
                    <button type="button" className="btn btn--quiet-danger" disabled={busy} onClick={() => (setConfirming(true), setChosen(null))}>
                      {t('profile.reset')}
                    </button>
                  )}
                </div>
                <StatusLine status={dataStatus} />
                {chosen && (
                  <div className="notice profile__confirm" role="alertdialog" aria-label={t('profile.import')}>
                    <p>
                      <strong>{t('profile.restoreFrom', { date: chosen.createdAt ? new Date(chosen.createdAt).toLocaleString(lang) : '?' })}</strong> {count('profile.restoreGames', chosen.games.length)}
                    </p>
                    <p>{t('profile.restoreEffect')}</p>
                    {session && <p>{t('profile.restoreAccount', { name: session.name })}</p>}
                    {chosen.ignored > 0 && <p>{count('profile.restoreIgnored', chosen.ignored)}</p>}
                    <div className="actions">
                      <button type="button" className="btn btn--primary" disabled={busy} onClick={() => void restore(chosen)}>
                        {t('profile.restoreDo')}
                      </button>
                      <button type="button" className="btn" disabled={busy} autoFocus onClick={() => setChosen(null)}>
                        {t('profile.cancel')}
                      </button>
                    </div>
                  </div>
                )}
                {confirming && (
                  <div className="notice notice--error profile__confirm" role="alertdialog" aria-label={t('profile.reset')}>
                    <p>{t('profile.resetConfirm')}</p>
                    <div className="actions">
                      <button type="button" className="btn btn--danger" disabled={busy} onClick={() => void reset()}>
                        {t('profile.resetDo')}
                      </button>
                      <button type="button" className="btn" disabled={busy} autoFocus onClick={() => setConfirming(false)}>
                        {t('profile.cancel')}
                      </button>
                    </div>
                  </div>
                )}
              </section>

              <section className="themes profile__section">
                <h2 className="themes__title">{t('profile.privacy')}</h2>
                <p className="field__note">{t('profile.privacyHere')}</p>
                <ul className="field__note profile__privacy">
                  <li>{t('profile.privacyAccount')}</li>
                  <li>{t('profile.privacySites')}</li>
                  <li>{t('profile.privacyCoach')}</li>
                </ul>
              </section>
              </>
            ),
          },
        ]}
      />
    </div>
  );
}
