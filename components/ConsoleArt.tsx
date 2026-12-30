// Stylized illustration of a PlayStation 5-style console (white shell, black core, glowing accent
// strip). It is original vector art, not Sony artwork and carries no logos. Colors that change with
// the tier come from the CSS custom properties (--accent, --accent-2).

export default function ConsoleArt({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 300 440" className={className} fill="none" role="img" aria-label="کنسول پلی‌استیشن ۵">
      <defs>
        <linearGradient id="ps-shell" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#D9DEE8" />
          <stop offset="0.5" stopColor="#FFFFFF" />
          <stop offset="1" stopColor="#D3D9E4" />
        </linearGradient>
        <filter id="ps-glow" x="-40%" y="-10%" width="180%" height="120%">
          <feGaussianBlur stdDeviation="5" result="b" />
          <feMerge>
            <feMergeNode in="b" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
      </defs>

      {/* stand */}
      <path d="M96 388h108l14 24H82z" fill="#14161d" />
      <ellipse cx="150" cy="414" rx="78" ry="9" fill="#000" fillOpacity="0.35" />

      {/* black core */}
      <rect x="112" y="34" width="76" height="356" rx="22" fill="#0b0c10" />

      {/* white shell wings */}
      <path d="M118 34C58 58 46 176 54 262c5 62 34 112 64 128z" fill="url(#ps-shell)" />
      <path d="M182 34c60 24 72 142 64 228-5 62-34 112-64 128z" fill="url(#ps-shell)" />
      <path d="M118 34C58 58 46 176 54 262" stroke="#FFFFFF" strokeOpacity="0.7" strokeWidth="2" />

      {/* accent light strip and disc slot */}
      <rect x="146" y="64" width="8" height="300" rx="4" fill="var(--accent)" filter="url(#ps-glow)" />
      <rect x="128" y="360" width="44" height="6" rx="3" fill="var(--accent-2)" fillOpacity="0.8" />

      {/* soft highlights */}
      <path d="M76 90c-10 40-12 96-8 140" stroke="#fff" strokeOpacity="0.55" strokeWidth="5" strokeLinecap="round" />
      <circle cx="150" cy="44" r="4" fill="#1d2029" />
    </svg>
  );
}

export function MiniConsole({ color }: { color: string }) {
  return (
    <svg viewBox="0 0 80 110" fill="none" aria-hidden="true">
      <rect x="30" y="6" width="20" height="96" rx="8" fill="#0b0c10" stroke={color} strokeWidth="2" />
      <path d="M32 6C12 14 8 50 11 74c2 18 12 28 21 30z" fill="#f4f6fa" stroke={color} strokeWidth="2.5" />
      <path d="M48 6c20 8 24 44 21 68-2 18-12 28-21 30z" fill="#f4f6fa" stroke={color} strokeWidth="2.5" />
      <rect x="38" y="16" width="4" height="78" rx="2" fill={color} />
    </svg>
  );
}
