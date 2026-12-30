export interface FerroLogoProps {
  size?: number;
  className?: string;
}

export function FerroLogo({ size = 24, className = '' }: FerroLogoProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="fb-logo-bg" x1="6" y1="4" x2="58" y2="60" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#1E1B4B" />
          <stop offset="48%" stopColor="#3730A3" />
          <stop offset="100%" stopColor="#4F46E5" />
        </linearGradient>
        <radialGradient id="fb-logo-glow" cx="0" cy="0" r="1" gradientUnits="userSpaceOnUse" gradientTransform="translate(52 12) rotate(135) scale(40)">
          <stop offset="0%" stopColor="#38BDF8" stopOpacity="0.48" />
          <stop offset="100%" stopColor="#38BDF8" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="fb-logo-bar" x1="16" y1="14" x2="48" y2="50" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFFFF" />
          <stop offset="100%" stopColor="#E0E7FF" />
        </linearGradient>
      </defs>

      <rect x="2" y="2" width="60" height="60" rx="15" fill="url(#fb-logo-bg)" />
      <rect x="2" y="2" width="60" height="60" rx="15" fill="url(#fb-logo-glow)" />
      <rect
        x="2.75"
        y="2.75"
        width="58.5"
        height="58.5"
        rx="14.25"
        stroke="white"
        strokeOpacity="0.22"
        strokeWidth="1.5"
      />

      {/* Forged F composed of rounded Kanban board bars */}
      <rect x="16" y="15" width="10" height="34" rx="4.5" fill="url(#fb-logo-bar)" />
      <rect x="16" y="15" width="32" height="10" rx="4.5" fill="url(#fb-logo-bar)" />
      <rect x="16" y="29" width="21" height="9.5" rx="4.5" fill="url(#fb-logo-bar)" />
      <rect x="40.5" y="29" width="7.5" height="9.5" rx="3.75" fill="#22D3EE" />
    </svg>
  );
}
