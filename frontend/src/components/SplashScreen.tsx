import { useCallback, useEffect, useRef, useState } from 'react';
import { HeroScene } from './HeroScene';

const AUTO_MS = 10_000;
const EXIT_MS = 700;

const FEATURES = [
  { text: 'Works offline on site', icon: 'M2 8.8a15 15 0 0 1 4.2-2.6M10 5.2A15 15 0 0 1 22 8.8M5 12.9a10 10 0 0 1 5.2-2.8M14.8 10.3A10 10 0 0 1 19 12.9M8.5 16.4a5 5 0 0 1 7 0M12 20h.01M2 2l20 20' },
  { text: 'Syncs automatically', icon: 'M21 12a9 9 0 0 1-15.5 6.2M3 12a9 9 0 0 1 15.5-6.2M21 4v5h-5M3 20v-5h5' },
  { text: 'Never loses your work', icon: 'M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10zM9 12l2 2 4-4' },
];

/**
 * Loading screen shown when the app opens. A click, tap or key press
 * (Enter, Space, Esc) continues straight away; otherwise it continues by
 * itself after 10 s. Either way it animates out to the main page. The app
 * starts (and syncs) underneath while this is on screen.
 */
export function SplashScreen({ onDone }: { onDone: () => void }) {
  const [leaving, setLeaving] = useState(false);
  const [secondsLeft, setSecondsLeft] = useState(AUTO_MS / 1000);
  const ref = useRef<HTMLDivElement>(null);
  const leavingRef = useRef(false);

  const leave = useCallback(() => {
    if (leavingRef.current) return;
    leavingRef.current = true;
    setLeaving(true);
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    setTimeout(onDone, reduced ? 0 : EXIT_MS);
  }, [onDone]);

  useEffect(() => {
    ref.current?.focus();
    const auto = setTimeout(leave, AUTO_MS);
    const tick = setInterval(() => setSecondsLeft((s) => Math.max(0, s - 1)), 1000);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Enter' || e.key === ' ' || e.key === 'Escape') {
        e.preventDefault();
        leave();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      clearTimeout(auto);
      clearInterval(tick);
      window.removeEventListener('keydown', onKey);
    };
  }, [leave]);

  return (
    <div
      ref={ref}
      className={`splash ${leaving ? 'splash--leaving' : ''}`}
      role="button"
      tabIndex={0}
      aria-label="Field Inspections is ready. Click or press Enter to continue."
      onClick={leave}
    >
      <div className="splash__glow" aria-hidden />
      <div className="splash__content">
        <div className="splash__brand">
          <span className="splash__logo" aria-hidden>
            <svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <rect x="5" y="3.5" width="14" height="18" rx="2" />
              <path d="M9 3.5h6v3H9z" />
              <path d="m9 13 2 2 4-4" />
            </svg>
          </span>
          <h1 className="splash__title">Field Inspections</h1>
        </div>
        <p className="splash__tagline">Inspect anywhere. Sync when you’re back online.</p>

        <div className="splash__art">
          <HeroScene idPrefix="splash" />
        </div>

        <ul className="splash__features" aria-hidden>
          {FEATURES.map((f) => (
            <li key={f.text}>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                <path d={f.icon} />
              </svg>
              {f.text}
            </li>
          ))}
        </ul>

        <div className="splash__progress" aria-hidden>
          <span className="splash__bar" style={{ animationDuration: `${AUTO_MS}ms` }} />
        </div>
        <p className="splash__hint">
          Click anywhere to continue <span className="splash__count">· opening in {secondsLeft}s</span>
        </p>
      </div>
    </div>
  );
}
