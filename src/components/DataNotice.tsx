import { useEffect, useState, useSyncExternalStore } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { endedSession, getSession, onSessionChange } from '../account/api';
import { lastSync, onSync, syncFailed } from '../account/sync';
import { useI18n } from '../i18n';
import { useStorageFull } from '../storage/space';

const DAY = 24 * 60 * 60 * 1000;
const problemNow = (): 'ended' | 'stale' | null => (endedSession() ? 'ended' : getSession() && syncFailed() && Date.now() - lastSync() > DAY ? 'stale' : null);
const watch = (listener: () => void) => {
  const stops = [onSync(listener), onSessionChange(listener)];
  return () => stops.forEach((stop) => stop());
};

/** O que põe o progresso em risco: aparelho sem espaço, em qualquer tela; e conta que parou de receber, fora das telas de jogo. */
export function DataNotice({ quiet }: { quiet: boolean }) {
  const { t } = useI18n();
  const full = useStorageFull();
  const problem = useSyncExternalStore(watch, problemNow);
  const { pathname } = useLocation();
  const [hidden, setHidden] = useState(false);
  useEffect(() => setHidden(false), [problem]);
  const account = !quiet && !hidden && pathname !== '/conta' ? problem : null;
  return (
    <div role="status">
      {(full || account) && (
        <div className="versao">
          <p>{t(full ? 'notice.full' : `notice.${account!}`)}</p>
          <Link className="btn" to={full ? '/partidas' : '/conta'}>
            {t(full ? 'notice.fullGames' : 'notice.open')}
          </Link>
          {!full && (
            <button type="button" className="btn btn--quiet" onClick={() => setHidden(true)}>
              {t('notice.hide')}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
