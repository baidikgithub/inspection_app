import { useNow, useSyncStatus } from '../hooks/useSync';
import { clientId } from '../sync/instance';
import { relativeTime } from '../sync/messages';

interface Props {
  demoOpen: boolean;
  onToggleDemo: () => void;
}

export function AppFooter({ demoOpen, onToggleDemo }: Props) {
  const status = useSyncStatus();
  const now = useNow(10_000);

  return (
    <footer className="footer">
      <div className="footer__inner">
        <span>© {new Date().getFullYear()} Field Inspections · v1.0</span>
        <span className="footer__meta">
          <span>Device ID {clientId.replace(/^device-/, "")}</span>
          <span className="footer__sep" aria-hidden>·</span>
          <span>Last synced {relativeTime(status.lastSyncedAt, now)}</span>
          <span className="footer__sep" aria-hidden>·</span>
          <span>Data is kept on this device</span>
        </span>
        <button className={`footer__link ${demoOpen ? 'is-active' : ''}`} onClick={onToggleDemo} aria-expanded={demoOpen}>
          Demo controls
        </button>
      </div>
    </footer>
  );
}
