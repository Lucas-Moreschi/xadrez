import { useEffect, useState, type CSSProperties } from 'react';
import { Link } from 'react-router-dom';
import { useI18n } from '../i18n';
import { lessonsOf } from '../learn/catalog';
import type { LearnState } from '../learn/progress';
import { currentLevel, upNext } from '../progress/plan';
import type { Profile } from '../storage/profile';
import { Piece } from './Piece';

/** lições por trecho: uma fileira de tabuleiro */
export const STRETCH = 8;
const KEY = 'xadrez.peao';

/** Onde o peão estava da última vez que a pessoa o viu; se ele andou desde então, ela vê o pulo. */
function lastSeen(level: number): number | null {
  try {
    const [seenLevel, seen] = (localStorage.getItem(KEY) ?? '').split(':').map(Number);
    return seenLevel === level && Number.isFinite(seen) ? seen : null;
  } catch {
    return null;
  }
}

function Row({ level, at, start, learn }: { level: number; at: number; start: number; learn: LearnState }) {
  const { t, tx } = useI18n();
  const lessons = lessonsOf(level).slice(start, start + STRETCH);
  const [shown, setShown] = useState(() => {
    const seen = lastSeen(level);
    return seen === null ? at : Math.max(start - 1, Math.min(seen, start + STRETCH - 1));
  });
  const [hops, setHops] = useState(0);
  // Casa com o balão aberto. O balão do navegador demora e não diz se a lição já foi feita.
  const [tip, setTip] = useState<number | null>(null);
  useEffect(() => {
    try {
      localStorage.setItem(KEY, `${level}:${at}`);
    } catch {
      // sem armazenamento: o peão só não pula
    }
    if (shown === at) return;
    const timer = window.setTimeout(() => {
      setShown(at);
      setHops((n) => n + 1);
    }, 350);
    return () => window.clearTimeout(timer);
  }, [level, at]); // eslint-disable-line react-hooks/exhaustive-deps

  const status = (i: number) => t(start + i === at ? 'path.here' : learn.lessons.get(lessons[i].id)?.done ? 'path.isDone' : 'path.open');

  return (
    <div className="percurso__trilha" onPointerLeave={() => setTip(null)}>
      <ol className="percurso__fila" style={{ '--n': shown - start } as CSSProperties}>
        <li className="percurso__peao" aria-hidden="true">
          <Piece key={hops} name="pawn" className={hops ? 'percurso__figura percurso__figura--pula' : 'percurso__figura'} />
        </li>
        {Array.from({ length: STRETCH }, (_, i) => {
          const lesson = lessons[i];
          if (!lesson) return <li key={i} className="percurso__casa" />;
          const done = Boolean(learn.lessons.get(lesson.id)?.done);
          const here = start + i === at;
          const close = () => setTip((open) => (open === i ? null : open));
          return (
            <li key={lesson.id} className={`percurso__casa${done && !here ? ' percurso__casa--feita' : ''}`}>
              <Link
                to={`/aprender/${lesson.id}`}
                aria-current={here ? 'step' : undefined}
                aria-label={`${tx(lesson.title)}. ${status(i)}`}
                onPointerEnter={(event) => event.pointerType === 'mouse' && setTip(i)}
                onFocus={(event) => event.currentTarget.matches(':focus-visible') && setTip(i)}
                onBlur={close}
                onKeyDown={(event) => event.key === 'Escape' && close()}
              >
                {done && !here && (
                  <svg viewBox="0 0 24 24" aria-hidden="true" className={hops ? 'percurso__feito' : undefined}>
                    <path d="M4 13l5 5L20 6" />
                  </svg>
                )}
              </Link>
            </li>
          );
        })}
      </ol>
      {tip !== null && lessons[tip] && (
        <div className="balao" style={{ '--i': tip } as CSSProperties} aria-hidden="true">
          <div className="balao__caixa">
            <strong>{tx(lessons[tip].title)}</strong>
            <span>
              {t('path.lesson', { n: start + tip + 1, minutes: lessons[tip].minutes })}. {status(tip)}
            </span>
          </div>
        </div>
      )}
    </div>
  );
}

/** As oito lições em volta da próxima. Uma casa por lição: terminar uma sempre faz o peão andar. */
export function CoursePath({ profile, learn }: { profile: Profile; learn: LearnState }) {
  const { t } = useI18n();
  const next = upNext(profile, learn);
  const level = next?.level ?? currentLevel(profile, learn);
  const lessons = lessonsOf(level);
  const at = next ? lessons.findIndex((lesson) => lesson.id === next.id) : lessons.length - 1;
  const start = Math.floor(at / STRETCH) * STRETCH;
  return (
    <nav className="percurso" aria-label={t('map.title')}>
      <strong>{t(`map.level.${level as 0}`)}</strong>
      <Row key={`${level}:${start}`} level={level} at={at} start={start} learn={learn} />
      <span>{t('path.stretch', { n: start / STRETCH + 1, total: Math.ceil(lessons.length / STRETCH) })}</span>
    </nav>
  );
}
