import { useId } from 'react';

export function Mark() {
  return (
    <svg width="32" height="32" viewBox="0 0 40 40" fill="none" aria-hidden>
      <rect x="3" y="3" width="34" height="34" rx="10" fill="var(--accent)" />
      <path
        d="M20 9L23.2 16.8L31 20L23.2 23.2L20 31L16.8 23.2L9 20L16.8 16.8Z"
        fill="var(--accent-ink)"
      />
    </svg>
  );
}

export function Landscape() {
  const prefix = useId().replace(/[^a-z0-9]/gi, '');
  const gridId = `${prefix}grid`;
  const fadeId = `${prefix}fade`;

  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden>
      <svg
        className="absolute inset-0 size-full"
        viewBox="0 0 960 320"
        preserveAspectRatio="xMaxYMid slice"
      >
        <defs>
          <pattern id={gridId} width="48" height="48" patternUnits="userSpaceOnUse">
            <path
              d="M48 0H0V48"
              fill="none"
              stroke="var(--border-strong)"
              strokeOpacity="0.32"
              strokeWidth="1"
            />
          </pattern>
          <radialGradient id={fadeId} cx="0.82" cy="0.32" r="0.65">
            <stop offset="0%" stopColor="var(--accent)" stopOpacity="0.16" />
            <stop offset="55%" stopColor="var(--accent)" stopOpacity="0.04" />
            <stop offset="100%" stopColor="var(--accent)" stopOpacity="0" />
          </radialGradient>
        </defs>
        <rect width="960" height="320" fill={`url(#${gridId})`} opacity="0.55" />
        <rect width="960" height="320" fill={`url(#${fadeId})`} />
        <g fill="none" stroke="var(--border-strong)" strokeOpacity="0.45">
          <circle cx="810" cy="128" r="140" strokeWidth="1" />
          <circle cx="810" cy="128" r="96" strokeWidth="1" />
          <circle cx="810" cy="128" r="52" strokeWidth="1" strokeDasharray="4 6" />
        </g>
        <path
          d="M520 320L810 128L960 228"
          fill="none"
          stroke="var(--accent)"
          strokeOpacity="0.22"
          strokeWidth="1.25"
        />
      </svg>
    </div>
  );
}
