import { useEffect, useState } from 'react';
import type { ChaosSettings } from '../sync/api';
import { useSyncStatus } from '../hooks/useSync';
import { api, engine } from '../sync/instance';

/** Demo controls (popover above the footer): simulate offline mode, outages and lost responses. */
export function DevPanel({ onClose }: { onClose: () => void }) {
  const status = useSyncStatus();
  const [chaos, setChaos] = useState<ChaosSettings | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    api.getChaos().then(
      (c) => {
        setChaos(c);
        setErr(null);
      },
      () => setErr('Server unreachable. Server-side controls are unavailable.'),
    );
  }, [status.connectivity]);

  const update = async (patch: Partial<ChaosSettings>) => {
    if (!chaos) return;
    try {
      setChaos(await api.setChaos({ ...chaos, ...patch }));
      setErr(null);
    } catch {
      setErr('Could not reach the server.');
    }
  };

  const Toggle = ({ checked, onChange, title, hint }: { checked: boolean; onChange: (v: boolean) => void; title: string; hint: string }) => (
    <label className="toggle">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span className="toggle__text">
        <span className="toggle__title">{title}</span>
        <span className="toggle__hint">{hint}</span>
      </span>
    </label>
  );

  return (
    <div className="demo" role="dialog" aria-label="Demo controls">
      <div className="demo__head">
        <strong>Demo controls</strong>
        <button className="icon-btn" onClick={onClose} aria-label="Close demo controls">
          ✕
        </button>
      </div>
      <div className="demo__body">
        <p className="demo__group">This device</p>
        <Toggle checked={status.forcedOffline} onChange={(v) => engine.setForcedOffline(v)} title="Simulate offline" hint="Stop talking to the server" />

        <p className="demo__group">Server</p>
        {chaos ? (
          <>
            <Toggle checked={chaos.fail_rate >= 1} onChange={(v) => void update({ fail_rate: v ? 1 : 0 })} title="Outage" hint="Every sync fails (503)" />
            <Toggle checked={chaos.fail_rate > 0 && chaos.fail_rate < 1} onChange={(v) => void update({ fail_rate: v ? 0.5 : 0 })} title="Flaky" hint="50% of syncs fail" />
            <Toggle
              checked={chaos.lose_response_rate > 0}
              onChange={(v) => void update({ lose_response_rate: v ? 0.5 : 0 })}
              title="Lost responses"
              hint="Saved, but 50% of replies are dropped"
            />
            <Toggle checked={chaos.delay_ms > 0} onChange={(v) => void update({ delay_ms: v ? 2000 : 0 })} title="Slow network" hint="2 s delay per sync" />
          </>
        ) : (
          <p className="demo__note">{err ?? 'Loading…'}</p>
        )}
        {chaos && err && <p className="field-error">{err}</p>}
        {status.lastError && <p className="demo__note">Last sync error: {status.lastError}</p>}
      </div>
    </div>
  );
}
