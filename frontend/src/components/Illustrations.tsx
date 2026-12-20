/**
 * Inline SVG illustrations in the app's green palette. They are part of the
 * bundle, so they show up offline too (no image requests), and they animate
 * with CSS (paused for users who prefer reduced motion).
 */

/** Empty list: a clipboard with a check mark, floating over a small site scene. */
export function EmptyIllustration({ size = 180 }: { size?: number }) {
  return (
    <svg className="illo" width={size} height={size * 0.8} viewBox="0 0 220 176" aria-hidden>
      <defs>
        <linearGradient id="illo-sky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#dcfce7" />
          <stop offset="1" stopColor="#f0fdf4" />
        </linearGradient>
      </defs>
      <ellipse cx="110" cy="150" rx="96" ry="18" fill="url(#illo-sky)" />
      <path d="M20 150c22-26 44-30 66-14s40 14 58-4 42-16 56 18z" fill="#bbf7d0" />
      <path d="M150 150V96h8v54M146 96h16l-8-14z" fill="#86efac" />
      <circle cx="44" cy="40" r="10" fill="#fde68a" className="illo-sun" />
      <g className="illo-float">
        <rect x="74" y="28" width="72" height="96" rx="10" fill="#fff" stroke="#16a34a" strokeWidth="3" />
        <rect x="94" y="20" width="32" height="14" rx="5" fill="#22c55e" />
        <path d="M88 58h44M88 74h44M88 90h28" stroke="#bbf7d0" strokeWidth="5" strokeLinecap="round" />
        <circle cx="132" cy="108" r="16" fill="#22c55e" />
        <path d="m125 108 5 5 9-10" fill="none" stroke="#fff" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" />
      </g>
    </svg>
  );
}

/** Create page: an inspector's clipboard, a site and a cloud that syncs when it can. */
export function SiteIllustration() {
  return (
    <svg className="illo" viewBox="0 0 280 240" width="100%" aria-hidden>
      <defs>
        <linearGradient id="site-bg" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#ecfdf5" />
          <stop offset="1" stopColor="#dcfce7" />
        </linearGradient>
      </defs>
      <rect x="0" y="0" width="280" height="240" rx="18" fill="url(#site-bg)" />
      {/* hills */}
      <path d="M0 196c40-36 80-40 120-18s70 20 100-6 50-14 60 0v68H0z" fill="#bbf7d0" />
      <path d="M0 214c50-22 96-22 140-6s90 10 140-6v38H0z" fill="#86efac" />
      {/* pylon */}
      <g stroke="#15803d" strokeWidth="3" fill="none" strokeLinecap="round">
        <path d="M206 190 222 92l16 98M210 166h24M214 136h16M218 112h8M198 104h48" />
      </g>
      {/* cloud with sync arrows */}
      <g className="illo-float-slow">
        <path d="M58 78a20 20 0 0 1 38-8 16 16 0 1 1 6 31H60a12 12 0 0 1-2-23z" fill="#fff" stroke="#22c55e" strokeWidth="3" />
        <g className="illo-spin" style={{ transformOrigin: '82px 86px' }}>
          <path d="M74 86a8 8 0 0 1 14-5M90 86a8 8 0 0 1-14 5" fill="none" stroke="#16a34a" strokeWidth="2.5" strokeLinecap="round" />
          <path d="m88 76 1 5-5 1M76 96l-1-5 5-1" fill="none" stroke="#16a34a" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
        </g>
      </g>
      {/* clipboard */}
      <g className="illo-float">
        <rect x="104" y="108" width="74" height="96" rx="10" fill="#fff" stroke="#16a34a" strokeWidth="3" />
        <rect x="124" y="100" width="34" height="14" rx="5" fill="#22c55e" />
        <path d="M118 136h46M118 152h46M118 168h30" stroke="#bbf7d0" strokeWidth="5" strokeLinecap="round" />
        <circle cx="166" cy="188" r="14" fill="#22c55e" />
        <path d="m160 188 4 4 8-9" fill="none" stroke="#fff" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
      </g>
    </svg>
  );
}
