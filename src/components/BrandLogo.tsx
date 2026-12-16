interface BrandLogoProps {
  size?: 'sm' | 'md' | 'lg';
  showTagline?: boolean;
}

export function BrandLogo({ size = 'md', showTagline = false }: BrandLogoProps) {
  const iconSize = size === 'lg' ? 40 : size === 'sm' ? 26 : 32;
  const textClass =
    size === 'lg' ? 'text-2xl sm:text-3xl' : size === 'sm' ? 'text-base' : 'text-lg';

  return (
    <div className="inline-flex items-center gap-2.5 select-none">
      <svg
        width={iconSize}
        height={iconSize}
        viewBox="0 0 36 36"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="shrink-0 drop-shadow-[0_2px_10px_rgba(56,189,248,0.28)]"
        aria-hidden="true"
      >
        <rect width="36" height="36" rx="9" fill="#0f172a" stroke="#1e293b" strokeWidth="1.5" />
        <rect x="7" y="7" width="11" height="11" rx="2" fill="#38bdf8" />
        <rect x="18" y="7" width="11" height="11" rx="2" fill="#1e293b" />
        <rect x="7" y="18" width="11" height="11" rx="2" fill="#1e293b" />
        <rect x="18" y="18" width="11" height="11" rx="2" fill="#0ea5e9" fillOpacity="0.85" />
        <circle cx="18" cy="18" r="3.5" fill="#0b1220" stroke="#e0f2fe" strokeWidth="1.5" />
      </svg>
      <div className="leading-tight">
        <div className={`font-bold tracking-tight text-slate-100 ${textClass}`}>
          Gambit<span className="text-sky-400">IQ</span>
        </div>
        {showTagline && (
          <div className="text-xs text-slate-400">Local Stockfish review, zero sign-in</div>
        )}
      </div>
    </div>
  );
}
