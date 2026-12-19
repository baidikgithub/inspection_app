import { useNow, useQueueCounts, useSyncStatus } from '../hooks/useSync';
import { engine } from '../sync/instance';
import { bannerMessage } from '../sync/messages';

/**
 * Slim strip under the header. Hidden when everything is synced (the header
 * and footer already say so); shown for offline, syncing, retrying, conflicts
 * and errors.
 */
export function StatusBanner() {
  const status = useSyncStatus();
  const counts = useQueueCounts();
  const now = useNow();
  const msg = bannerMessage(status, counts, now);

  if (msg.tone === 'ok') return null;
  const showRetry = status.phase === 'waiting_retry' && !status.forcedOffline;

  return (
    <div className={`strip strip--${msg.tone}`} role="status" aria-live="polite">
      <div className="strip__inner">
        <strong>{msg.title}</strong>
        <span className="strip__detail">{msg.detail}</span>
        {showRetry && (
          <button className="strip__action" onClick={() => void engine.retryNow()}>
            Retry now
          </button>
        )}
      </div>
    </div>
  );
}
