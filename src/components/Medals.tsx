import { useI18n, type MessageKey } from '../i18n';
import { ACHIEVEMENTS, type Achievement, type AchievementGroup, type AchievementInput } from '../progress/achievements';
import { Meter } from './Meter';
import { Piece } from './Piece';

const GROUPS: AchievementGroup[] = ['course', 'tactics', 'games', 'habit'];

/** As conquistas como medalhas: latão para as ganhas, madeira para as que faltam, com quanto falta. */
export function Medals({ input }: { input: AchievementInput }) {
  const { t, lang } = useI18n();
  const dates = input.profile.achievements;
  const name = ({ id, n }: Achievement) => t(`achv.${id}` as MessageKey, { n: n ?? 0 });
  const ratio = (item: Achievement) => {
    const [have, need] = item.progress(input);
    return Math.min(1, have / need);
  };
  const next = ACHIEVEMENTS.filter((item) => !dates[item.id] && ratio(item) > 0)
    .sort((a, b) => ratio(b) - ratio(a))
    .slice(0, 3);

  const medal = (item: Achievement) => {
    const at = dates[item.id];
    const [have, need] = item.progress(input);
    return (
      <li key={item.id} className={`medalha${at ? ' medalha--ganha' : ''}`}>
        <span className="medalha__moeda">
          <Piece name={item.piece} side={at ? 'w' : 'b'} />
        </span>
        <span className="medalha__texto">
          <strong>{name(item)}</strong>
          {at ? (
            <span>{t('achv.on', { date: new Date(at).toLocaleDateString(lang === 'pt' ? 'pt-BR' : 'en') })}</span>
          ) : need > 1 ? (
            <>
              <Meter value={(Math.min(have, need) / need) * 100} label={`${have}/${need}`} />
              <span>
                {Math.round(Math.min(have, need))}/{need}
              </span>
            </>
          ) : (
            <span>{t('achv.todo')}</span>
          )}
        </span>
      </li>
    );
  };

  return (
    <>
      <section className="themes">
        <h2 className="themes__title">
          {t('evolve.achievements')}{' '}
          <span className="field__note">{t('evolve.achievementsCount', { done: ACHIEVEMENTS.filter((item) => dates[item.id]).length, total: ACHIEVEMENTS.length })}</span>
        </h2>
        {next.length > 0 && (
          <>
            <h3 className="report__title">{t('achv.next')}</h3>
            <ul className="medalhas medalhas--perto">{next.map(medal)}</ul>
          </>
        )}
      </section>
      {GROUPS.map((group) => (
        <section key={group} className="themes">
          <h3 className="report__title">{t(`achv.group.${group}`)}</h3>
          <ul className="medalhas">{ACHIEVEMENTS.filter((item) => item.group === group && !next.includes(item)).map(medal)}</ul>
        </section>
      ))}
    </>
  );
}
