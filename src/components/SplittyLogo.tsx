interface SplittyLogoProps {
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

const SIZE_MAP = {
  sm: 32,
  md: 40,
  lg: 48,
} as const;

/**
 * Icona simpatica di Splitty: una monetina-scontrino sorridente divisa in due
 * metà armoniose (smeraldo e blu ardesia) che rappresenta la divisione equa.
 */
export function SplittyLogo({ size = 'md', className = '' }: SplittyLogoProps) {
  const px = SIZE_MAP[size];
  return (
    <svg
      width={px}
      height={px}
      viewBox="0 0 48 48"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className={`shrink-0 ${className}`}
    >
      {/* Sfondo arrotondato stile fintech */}
      <rect width="48" height="48" rx="14" fill="#0F172A" />

      {/* Metà sinistra della monetina (verde smeraldo) */}
      <path
        d="M23 9.5C15.268 9.5 9 15.768 9 23.5C9 31.232 15.268 37.5 23 37.5V9.5Z"
        fill="#10B981"
      />

      {/* Metà destra della monetina (giallo caldo / ambra) */}
      <path
        d="M25 10.5C32.732 10.5 39 16.768 39 24.5C39 32.232 32.732 38.5 25 38.5V10.5Z"
        fill="#FBBF24"
      />

      {/* Occhietti simpatici */}
      <circle cx="18" cy="22" r="2.2" fill="#0F172A" />
      <circle cx="30" cy="23" r="2.2" fill="#0F172A" />
      <circle cx="17.3" cy="21.2" r="0.7" fill="#FFFFFF" />
      <circle cx="29.3" cy="22.2" r="0.7" fill="#FFFFFF" />

      {/* Guancette rosate */}
      <ellipse cx="15.5" cy="25.5" rx="2" ry="1.2" fill="#059669" opacity="0.5" />
      <ellipse cx="32.5" cy="26.5" rx="2" ry="1.2" fill="#F59E0B" opacity="0.65" />

      {/* Sorriso felice a cavallo della linea di split */}
      <path
        d="M20.5 27.5C21.6 29.3 26.4 29.8 27.8 27.8"
        stroke="#0F172A"
        strokeWidth="2.3"
        strokeLinecap="round"
      />
    </svg>
  );
}
