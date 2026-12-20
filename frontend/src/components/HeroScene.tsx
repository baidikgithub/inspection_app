// Note: CSS animations set `transform`, which would replace an SVG transform
// attribute, so animated parts sit in an inner <g> inside the positioned one.

/**
 * The app's main picture: a field inspector at a site (substation, pylon,
 * wind turbine) under a sky with drifting clouds and a "synced" badge.
 * Inline SVG, so it works offline and stays sharp at any size; the motion
 * is CSS and switches off for people who prefer reduced motion.
 */
export function HeroScene({ className = '', idPrefix = 'hero' }: { className?: string; idPrefix?: string }) {
  const id = (s: string) => `${idPrefix}-${s}`;
  return (
    <svg className={`hero-scene ${className}`} viewBox="0 0 600 320" role="img" aria-label="A field inspector checking a site with a clipboard">
      <defs>
        <linearGradient id={id('sky')} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#e9fdf1" />
          <stop offset="1" stopColor="#c9f5da" />
        </linearGradient>
        <linearGradient id={id('hill1')} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#a7f0c2" />
          <stop offset="1" stopColor="#86e7ab" />
        </linearGradient>
        <linearGradient id={id('hill2')} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#6edc97" />
          <stop offset="1" stopColor="#4cc97c" />
        </linearGradient>
        <radialGradient id={id('sun')} cx="0.5" cy="0.5" r="0.5">
          <stop offset="0" stopColor="#fff7c2" />
          <stop offset="0.6" stopColor="#fde68a" />
          <stop offset="1" stopColor="#fde68a" stopOpacity="0" />
        </radialGradient>
      </defs>

      {/* sky and sun */}
      <rect width="600" height="320" rx="24" fill={`url(#${id('sky')})`} />
      <circle className="hs-sun" cx="470" cy="70" r="46" fill={`url(#${id('sun')})`} />
      <circle cx="470" cy="70" r="22" fill="#fcd34d" />

      {/* drifting clouds */}
      <g className="hs-cloud hs-cloud--a" fill="#fff" opacity="0.95">
        <ellipse cx="120" cy="64" rx="34" ry="14" />
        <ellipse cx="146" cy="56" rx="24" ry="16" />
        <ellipse cx="98" cy="58" rx="18" ry="11" />
      </g>
      <g className="hs-cloud hs-cloud--b" fill="#fff" opacity="0.85">
        <ellipse cx="320" cy="40" rx="28" ry="11" />
        <ellipse cx="340" cy="34" rx="18" ry="12" />
      </g>

      {/* hills */}
      <path d="M0 220c60-46 120-56 190-30s120 26 180-6 120-34 230 4v132H0z" fill={`url(#${id('hill1')})`} />

      {/* wind turbine */}
      <g transform="translate(110 118)">
        <path d="M-3 0h6l4 108h-14z" fill="#f0fdf4" stroke="#15803d" strokeWidth="2" />
        <g className="hs-blades">
          <path d="M0 0 4-50 0-56-4-50z" fill="#fff" stroke="#15803d" strokeWidth="2" strokeLinejoin="round" />
          <path d="M0 0 4-50 0-56-4-50z" fill="#fff" stroke="#15803d" strokeWidth="2" strokeLinejoin="round" transform="rotate(120)" />
          <path d="M0 0 4-50 0-56-4-50z" fill="#fff" stroke="#15803d" strokeWidth="2" strokeLinejoin="round" transform="rotate(240)" />
          <circle r="5" fill="#22c55e" stroke="#15803d" strokeWidth="2" />
        </g>
      </g>

      {/* pylon with lines */}
      <g stroke="#166534" strokeWidth="3" fill="none" strokeLinecap="round" strokeLinejoin="round">
        <path d="M470 236 488 118l18 118M476 200h24M480 172h16M483 146h10M462 128h52M466 142h44" />
        <path d="M514 128c30 12 56 14 86 10M462 128c-40 14-70 18-110 16" strokeWidth="1.5" opacity="0.6" />
      </g>

      {/* substation building */}
      <g>
        <rect x="300" y="170" width="96" height="62" rx="6" fill="#f0fdf4" stroke="#15803d" strokeWidth="2.5" />
        <path d="M294 172 348 144l54 28" fill="#dcfce7" stroke="#15803d" strokeWidth="2.5" strokeLinejoin="round" />
        <rect x="314" y="190" width="18" height="16" rx="2" fill="#bae6fd" stroke="#15803d" strokeWidth="2" />
        <rect x="364" y="190" width="18" height="16" rx="2" fill="#bae6fd" stroke="#15803d" strokeWidth="2" />
        <rect x="340" y="198" width="16" height="34" rx="2" fill="#86efac" stroke="#15803d" strokeWidth="2" />
        <path d="m344 168 6-10-2 8h6l-6 10 2-8z" fill="#facc15" stroke="#a16207" strokeWidth="1" />
      </g>

      {/* front hill */}
      <path d="M0 262c80-26 170-28 260-8s180 22 340-6v72H0z" fill={`url(#${id('hill2')})`} />

      {/* inspector */}
      <g transform="translate(212 170)">
        <g className="hs-inspector">
        <ellipse cx="18" cy="100" rx="26" ry="5" fill="#15803d" opacity="0.25" />
        {/* legs */}
        <path d="M8 62v34M28 62v34" stroke="#1e3a2a" strokeWidth="9" strokeLinecap="round" />
        {/* body with hi-vis vest */}
        <rect x="-2" y="18" width="40" height="50" rx="12" fill="#22c55e" />
        <path d="M4 22v40M32 22v40" stroke="#fde047" strokeWidth="4" />
        <path d="M-2 44h40" stroke="#fde047" strokeWidth="4" />
        {/* head + hard hat */}
        <circle cx="18" cy="6" r="12" fill="#f5c9a8" />
        <path d="M4 2a14 14 0 0 1 28 0z" fill="#facc15" stroke="#ca8a04" strokeWidth="1.5" />
        <rect x="2" y="0" width="32" height="4" rx="2" fill="#eab308" />
        {/* arm + clipboard */}
        <path d="M36 30l14 14" stroke="#22c55e" strokeWidth="9" strokeLinecap="round" />
        <g className="hs-clipboard">
          <rect x="44" y="28" width="26" height="34" rx="4" fill="#fff" stroke="#15803d" strokeWidth="2" />
          <rect x="51" y="25" width="12" height="6" rx="2" fill="#16a34a" />
          <path d="M49 40h16M49 47h16M49 54h10" stroke="#86efac" strokeWidth="2.5" strokeLinecap="round" />
        </g>
        </g>
      </g>

      {/* synced badge */}
      <g transform="translate(540 236)">
        <g className="hs-badge">
        <circle r="26" fill="#fff" stroke="#22c55e" strokeWidth="3" />
        <path d="M-12 4a10 10 0 0 1 4-18 12 12 0 0 1 22 4 8 8 0 0 1-2 16h-20a6 6 0 0 1-4-2z" fill="#dcfce7" stroke="#16a34a" strokeWidth="2" />
        <path d="m-6 0 4 4 8-9" fill="none" stroke="#16a34a" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
        </g>
      </g>
    </svg>
  );
}
