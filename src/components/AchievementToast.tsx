import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useI18n, type MessageKey } from '../i18n';
import { ACHIEVEMENTS, collectAchievements } from '../progress/achievements';
import { onDataChange } from '../storage/data';
import { Piece } from './Piece';

const SHOW_MS = 9000;

/** Avisa na hora em que uma conquista sai, em qualquer tela. */
export default function AchievementToast() {
  const { t, count } = useI18n();
  const [won, setWon] = useState<string[]>([]);

  useEffect(() => {
    let timer = 0;
    // Espera a poeira baixar: terminar uma partida ou uma prova grava vários registros em seguida.
    const soon = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        void collectAchievements().then((ids) => ids.length > 0 && setWon(ids), () => undefined);
      }, 1500);
    };
    soon();
    const stop = onDataChange(soon);
    return () => {
      window.clearTimeout(timer);
      stop();
    };
  }, []);

  useEffect(() => {
    if (won.length === 0) return;
    const timer = window.setTimeout(() => setWon([]), SHOW_MS);
    return () => window.clearTimeout(timer);
  }, [won]);

  const first = ACHIEVEMENTS.find((item) => item.id === won[0]);
  return (
    <div className="conquista" role="status">
      {first && (
        <div className="conquista__cartao">
          <Piece name={first.piece} />
          <p>
            <strong>{count('achv.new', won.length)}</strong>
            <span>{won.length === 1 && t(`achv.${first.id}` as MessageKey, { n: first.n ?? 0 })}</span>
          </p>
          <Link to="/evoluir" onClick={() => setWon([])}>
            {t('achv.see')}
          </Link>
          <button type="button" onClick={() => setWon([])} aria-label={t('help.close')}>
            ×
          </button>
        </div>
      )}
    </div>
  );
}
