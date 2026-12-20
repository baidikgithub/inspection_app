import { useNow, useSyncStatus } from '../hooks/useSync';
import { useUserName } from '../identity';
import { clientId } from '../sync/instance';
import { relativeTime } from '../sync/messages';

interface Props {
  demoOpen: boolean;
  onToggleDemo: () => void;
  onEditName: () => void;
}

export function AppFooter({ demoOpen, onToggleDemo, onEditName }: Props) {
  const status = useSyncStatus();
  const name = useUserName();
  const now = useNow(10_000);

  return (
    <footer className="footer">
      <div className="footer__inner">
        <span>© {new Date().getFullYear()} Field Inspections · v1.0</span>
        <span className="footer__meta">
          <button className="footer__link" onClick={onEditName} title="Change the name shown on your changes">
            {name ? `Inspector: ${name}` : 'Set your name'}
          </button>
          <span className="footer__sep" aria-hidden>·</span>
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
