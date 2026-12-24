import { Link } from 'react-router-dom';
import { useI18n } from '../i18n';
import { LEVELS, lessonsOf } from '../learn/catalog';
import type { LearnState } from '../learn/progress';
import { Piece } from './Piece';

const SQUARES = 8;

/** Uma fileira do percurso: cada casa vale um oitavo do nível, e o peão fica na casa em que a pessoa está. */
export function LevelSquares({ level, done, total, here, crown = false }: { level: number; done: number; total: number; here: boolean; crown?: boolean }) {
  const passed = total ? Math.floor((done / total) * SQUARES) : 0;
  return (
    <span className="map__squares" aria-hidden="true">
      {Array.from({ length: SQUARES }, (_, i) => {
        const pawn = here && i === Math.min(passed, SQUARES - 1);
        const tone = `map__square${(level + i) % 2 ? '' : ' map__square--dark'}`;
        if (pawn) return <Piece key={i} name="pawn" className={`${tone} map__square--here`} />;
        if (crown && i === SQUARES - 1 && i >= passed) return <Piece key={i} name="queen" className={tone} />;
        return (
          <span key={i} className={tone}>
            {i < passed && (
              <svg viewBox="0 0 24 24">
                <path d="M4 13l5 5L20 6" fill="none" stroke="currentColor" strokeWidth="3" />
              </svg>
            )}
          </span>
        );
      })}
    </span>
  );
}

/** O curso como tabuleiro: cinco níveis de baixo para cima, com o peão onde a pessoa está. */
export function CourseMap({ learn, level }: { learn: LearnState; level: number }) {
  const { t } = useI18n();
  return (
    <nav className="map" aria-label={t('map.title')}>
      {[...LEVELS].reverse().map((value) => {
        const lessons = lessonsOf(value);
        const done = lessons.filter((lesson) => learn.lessons.get(lesson.id)?.done).length;
        return (
          <Link key={value} className="map__row" to={`/aprender?nivel=${value}`}>
            <span className="map__label">
              <strong>{t(`map.level.${value}`)}</strong>
              <span>{t(`map.goal.${value}`)}</span>
              <span>{t('map.count', { done, total: lessons.length })}</span>
            </span>
            <LevelSquares level={value} done={done} total={lessons.length} here={value === level} crown={value === 4} />
          </Link>
        );
      })}
    </nav>
  );
}
