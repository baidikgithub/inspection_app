import { useQueueCounts, useSyncStatus } from '../hooks/useSync';
import { engine } from '../sync/instance';

function Logo() {
  return (
    <svg width="26" height="26" viewBox="0 0 24 24" aria-hidden fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <rect x="5" y="3.5" width="14" height="18" rx="2" />
      <path d="M9 3.5h6v3H9z" />
      <path d="m9 13 2 2 4-4" />
    </svg>
  );
}

export function AppHeader() {
  const status = useSyncStatus();
  const counts = useQueueCounts();

  const state = status.connectivity === 'offline' ? 'offline' : status.phase === 'syncing' ? 'syncing' : status.phase === 'waiting_retry' ? 'retry' : 'online';
  const label = { offline: 'Offline', syncing: 'Syncing', retry: 'Reconnecting', online: 'Online' }[state];
  const canSync = !status.forcedOffline && status.phase !== 'syncing';

  return (
    <header className="header">
      <div className="header__inner">
        <div className="brand">
          <span className="brand__mark">
            <Logo />
          </span>
          <div className="brand__text">
            <span className="brand__name">Field Inspections</span>
            <span className="brand__tag">Site inspection &amp; offline sync</span>
          </div>
        </div>

        <div className="header__actions">
          {counts.pending > 0 && (
            <span className="header__chip" title="Changes saved on this device, waiting to sync">
              {counts.pending} pending
            </span>
          )}
          <span className={`conn conn--${state}`} role="status" aria-live="polite">
            <span className="conn__dot" aria-hidden />
            {label}
          </span>
          <button className="btn btn--header" onClick={() => void engine.retryNow()} disabled={!canSync} title="Sync now">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden className={state === 'syncing' ? 'spin' : ''}>
              <path d="M21 12a9 9 0 0 1-15.5 6.2M3 12a9 9 0 0 1 15.5-6.2" />
              <path d="M21 4v5h-5M3 20v-5h5" />
            </svg>
            Sync
          </button>
        </div>
      </div>
    </header>
  );
}
