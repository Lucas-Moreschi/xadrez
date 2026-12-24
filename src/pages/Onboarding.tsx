import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { fetchSiteRatings } from '../account/siteRatings';
import { PathStrip } from '../components/PathStrip';
import { Piece, type PieceName } from '../components/Piece';
import { useI18n } from '../i18n';
import { LESSONS } from '../learn/catalog';
import { updateProfile, useProfile, type Profile } from '../storage/profile';
import { useSettings } from '../storage/settings';

type Level = 'never' | 'rules' | 'plays';
type Motive = NonNullable<Profile['motive']>;

const LEVEL_OPTIONS: Array<[Level, PieceName]> = [['never', 'pawn'], ['rules', 'knight'], ['plays', 'queen']];
const MOTIVES: Array<[Motive, PieceName]> = [['friends', 'king'], ['rating', 'rook'], ['fun', 'bishop']];
const MINUTES = [15, 30, 60] as const;
const TOUR = [
  { id: 'home', piece: 'pawn', items: 3 },
  { id: 'learn', piece: 'knight', items: 3 },
  { id: 'train', piece: 'queen', items: 4 },
  { id: 'play', piece: 'rook', items: 3 },
  { id: 'analyze', piece: 'bishop', items: 3 },
  { id: 'progress', piece: 'king', items: 3 },
] as const satisfies ReadonlyArray<{ id: string; piece: PieceName; items: number }>;

const QUESTIONS = 4;

/** De onde partem os ratings de quem ainda não tem nenhum, conforme a resposta. */
const FIRST_RATING: Record<Level, { puzzle: number; bots: number } | null> = { never: { puzzle: 400, bots: 250 }, rules: { puzzle: 500, bots: 400 }, plays: null };

/** Quem sabe as regras, mas perde peças, começa pelo valor delas. */
const KEEP_PIECES_LESSON = 'n0-13-valor-das-pecas';

/** Ratings iniciais, sem mexer nos que já se apoiam em alguma partida ou problema. */
const startRatings = (base: { puzzle: number; bots: number }, latest: Profile): Partial<Profile> => ({
  ...(latest.puzzle.n === 0 ? { puzzle: { r: base.puzzle, n: 0 } } : {}),
  bots: Object.fromEntries(Object.entries(latest.bots).map(([rhythm, rating]) => [rhythm, rating.n === 0 ? { r: base.bots, n: 0 } : rating])) as Profile['bots'],
});

/** Boas-vindas: quatro perguntas e a primeira ação. `?passeio=1` mostra o passeio pelas áreas, que fica em Ajustes. */
export default function OnboardingPage() {
  const { t } = useI18n();
  const { settings, update } = useSettings();
  const profile = useProfile();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const tourOnly = params.has('passeio');
  const first = tourOnly ? QUESTIONS : 0;
  const total = tourOnly ? QUESTIONS + TOUR.length : QUESTIONS;
  const [step, setStep] = useState(first);
  const [level, setLevel] = useState<Level | null>(null);
  const [motive, setMotive] = useState<Motive | null>(null);
  const [chesscom, setChesscom] = useState<string | null>(null);
  const [name, setName] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const title = useRef<HTMLHeadingElement>(null);

  // A cada passo o foco vai para o título, para o leitor de tela anunciar a pergunta nova.
  useEffect(() => {
    title.current?.focus();
    window.scrollTo(0, 0);
  }, [step]);

  const chosenMotive = motive ?? profile.motive ?? null;
  const tour = step >= QUESTIONS ? TOUR[step - QUESTIONS] : null;
  const last = step === total - 1;

  const finish = async () => {
    const base = level && FIRST_RATING[level];
    await updateProfile((latest) => ({
      onboarded: true,
      ...(base ? { placedLevel: 0, knowsRules: level === 'rules', ...startRatings(base, latest) } : {}),
    }));
    if (level === 'never') navigate(`/aprender/${LESSONS[0].id}`);
    else if (level === 'rules') navigate(`/aprender/${KEEP_PIECES_LESSON}`);
    else if (level === 'plays') navigate('/aprender/nivelamento');
    else navigate('/');
  };

  const skip = async () => {
    // Sem resposta, trata como quem nunca jogou: só lições, até saber mover as peças. Quem já tem história fica como está.
    await updateProfile((latest) => ({
      onboarded: true,
      ...(latest.placedLevel === null && latest.puzzle.n === 0 && !latest.siteRatings ? { placedLevel: 0, ...startRatings(FIRST_RATING.never!, latest) } : {}),
    }));
    navigate('/');
  };

  const advance = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    setError(null);
    if (step === 1 && chosenMotive) {
      await updateProfile({ motive: chosenMotive });
      const user = (chesscom ?? profile.chesscom).trim();
      if (chosenMotive === 'rating' && user && user !== profile.chesscom) {
        setBusy(true);
        try {
          await updateProfile({ chesscom: user, siteRatings: await fetchSiteRatings(user) });
        } catch (reason) {
          setError(t((reason as Error).message === 'notfound' ? 'evolve.notFound' : 'evolve.network'));
          return;
        } finally {
          setBusy(false);
        }
      }
    }
    if (step === 3) await updateProfile({ name: (name ?? profile.name).trim() });
    if (last) await finish();
    else setStep(step + 1);
  };

  const blocked = (step === 0 && !level) || (step === 1 && !chosenMotive);

  return (
    <div className="onb">
      <div className="onb__top">
        <span className="brand">{t('app.name')}</span>
        <span>
          <button type="button" lang={settings.lang === 'pt' ? 'en' : 'pt'} onClick={() => update({ lang: settings.lang === 'pt' ? 'en' : 'pt' })}>
            {settings.lang === 'pt' ? 'English' : 'Português'}
          </button>{' '}
          <button type="button" onClick={() => void skip()}>
            {t('onb.skip')}
          </button>
        </span>
      </div>

      <PathStrip index={step - first} total={total - first} label={t('onb.step', { n: step - first + 1, total: total - first })} />

      <form className="sheet onb__sheet" onSubmit={(event) => void advance(event)}>
        {tour ? (
          <>
            <div className="onb__tour">
              <Piece name={tour.piece} className="map__square" />
              <div>
                <h1 ref={title} tabIndex={-1} className="sheet__title">
                  {t(`onb.${tour.id}.title`)}
                </h1>
              </div>
            </div>
            <p className="sheet__lede">{t(`onb.${tour.id}.text`)}</p>
            <div className="onb__body">
              <ul className="onb__list">
                {Array.from({ length: tour.items }, (_, i) => {
                  const key = `onb.${tour.id}.${i + 1}` as `onb.home.1`;
                  return (
                    <li key={key}>
                      <strong>{t(key)}</strong>
                      {t(`${key}.text` as 'onb.home.1.text')}
                    </li>
                  );
                })}
              </ul>
            </div>
          </>
        ) : (
          <>
            <h1 ref={title} tabIndex={-1} className="sheet__title">
              {t(`onb.q${step}.title` as 'onb.q0.title')}
            </h1>
            <p className="sheet__lede">{t(`onb.q${step}.text` as 'onb.q0.text')}</p>
            <div className="onb__body">
              {step === 0 && (
                <fieldset aria-label={t('onb.q0.title')}>
                  {LEVEL_OPTIONS.map(([value, piece]) => (
                    <label key={value} className="onb__option">
                      <input type="radio" name="level" checked={level === value} onChange={() => setLevel(value)} />
                      <span>
                        <strong>{t(`onb.level.${value}`)}</strong>
                        <span>{t(`onb.level.${value}.text`)}</span>
                      </span>
                      <Piece name={piece} />
                    </label>
                  ))}
                </fieldset>
              )}
              {step === 1 && (
                <>
                  <fieldset aria-label={t('onb.q1.title')}>
                    {MOTIVES.map(([value, piece]) => (
                      <label key={value} className="onb__option">
                        <input type="radio" name="motive" checked={chosenMotive === value} onChange={() => setMotive(value)} />
                        <span>
                          <strong>{t(`onb.motive.${value}`)}</strong>
                          <span>{t(`onb.motive.${value}.text`)}</span>
                        </span>
                        <Piece name={piece} />
                      </label>
                    ))}
                  </fieldset>
                  {chosenMotive === 'rating' && (
                    <label className="field" htmlFor="onb-chesscom">
                      <strong>{t('onb.chesscom')}</strong>
                      <input id="onb-chesscom" className="input" value={chesscom ?? profile.chesscom} autoComplete="off" autoCapitalize="none" spellCheck={false} onChange={(event) => setChesscom(event.target.value)} />
                      <span className="field__note">{t('profile.sitesHelp')}</span>
                    </label>
                  )}
                  {error && (
                    <p className="notice notice--error" role="alert">
                      {error}
                    </p>
                  )}
                </>
              )}
              {step === 2 && (
                <fieldset aria-label={t('onb.q2.title')}>
                  {MINUTES.map((minutes) => (
                    <label key={minutes} className="onb__option">
                      <input type="radio" name="minutes" checked={profile.minutesPerDay === minutes} onChange={() => void updateProfile({ minutesPerDay: minutes })} />
                      <span>
                        <strong>{t('onb.minutes', { n: minutes })}</strong>
                        <span>{t(`onb.minutes.${minutes}`)}</span>
                      </span>
                    </label>
                  ))}
                </fieldset>
              )}
              {step === 3 && (
                <input className="input onb__name" aria-label={t('onb.q3.title')} value={name ?? profile.name} maxLength={24} autoComplete="nickname" placeholder={t('onb.name')} onChange={(event) => setName(event.target.value)} />
              )}
            </div>
          </>
        )}
        {step === 0 && !tourOnly && (
          <p className="sheet__lede">
            <Link to="/conta">{t('onb.haveAccount')}</Link>
          </p>
        )}
        <div className="onb__actions">
          {step > first && (
            <button type="button" className="btn" onClick={() => setStep(step - 1)}>
              {t('onb.back')}
            </button>
          )}
          <button type="submit" className="btn btn--primary" disabled={blocked || busy}>
            {last ? t(level ? `onb.finish.${level}` : 'onb.finish.home') : t('onb.next')}
          </button>
        </div>
      </form>
    </div>
  );
}
