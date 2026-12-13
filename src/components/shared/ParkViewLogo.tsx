import React, { useId } from 'react';

interface ParkViewLogoProps {
  size?: 'sm' | 'md' | 'lg';
  tone?: 'dark' | 'light';
  showWordmark?: boolean;
}

/**
 * Custom ParkView brand mark: spatial viewfinder corners framing a geometric
 * parking "P" bay glyph with a live emerald beacon dot.
 */
export const ParkViewLogo: React.FC<ParkViewLogoProps> = ({
  size = 'md',
  tone = 'dark',
  showWordmark = true,
}) => {
  const uid = useId().replace(/:/g, '');
  const bgGradId = `pv-bg-${uid}`;
  const accentGradId = `pv-accent-${uid}`;

  const dims =
    size === 'sm' ? 'h-8 w-8' : size === 'lg' ? 'h-12 w-12' : 'h-9 w-9';
  const textSize =
    size === 'sm' ? 'text-lg' : size === 'lg' ? 'text-2xl' : 'text-xl';

  return (
    <div className="inline-flex items-center gap-2.5 select-none">
      <div
        className={`${dims} relative shrink-0 rounded-xl shadow-[0_6px_16px_-4px_rgba(6,78,59,0.38)]`}
        aria-hidden="true"
      >
        <svg
          viewBox="0 0 64 64"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          className="h-full w-full"
        >
          <defs>
            <linearGradient
              id={bgGradId}
              x1="6"
              y1="4"
              x2="58"
              y2="60"
              gradientUnits="userSpaceOnUse"
            >
              <stop offset="0%" stopColor={tone === 'light' ? '#0F766E' : '#064E3B'} />
              <stop offset="52%" stopColor="#047857" />
              <stop offset="100%" stopColor="#0D9488" />
            </linearGradient>
            <linearGradient
              id={accentGradId}
              x1="20"
              y1="14"
              x2="48"
              y2="48"
              gradientUnits="userSpaceOnUse"
            >
              <stop offset="0%" stopColor="#A7F3D0" />
              <stop offset="100%" stopColor="#34D399" />
            </linearGradient>
          </defs>

          <rect x="1.5" y="1.5" width="61" height="61" rx="16" fill={`url(#${bgGradId})`} />
          <rect
            x="2.25"
            y="2.25"
            width="59.5"
            height="59.5"
            rx="15.25"
            stroke="#FFFFFF"
            strokeOpacity={tone === 'light' ? '0.35' : '0.18'}
            strokeWidth="1.5"
          />

          {/* Spatial viewfinder corner ticks */}
          <path
            d="M13 20V15C13 13.8954 13.8954 13 15 13H20"
            stroke="#6EE7B7"
            strokeOpacity="0.78"
            strokeWidth="2.3"
            strokeLinecap="round"
          />
          <path
            d="M44 13H49C50.1046 13 51 13.8954 51 15V20"
            stroke="#6EE7B7"
            strokeOpacity="0.78"
            strokeWidth="2.3"
            strokeLinecap="round"
          />
          <path
            d="M13 44V49C13 50.1046 13.8954 51 15 51H20"
            stroke="#6EE7B7"
            strokeOpacity="0.78"
            strokeWidth="2.3"
            strokeLinecap="round"
          />
          <path
            d="M44 51H49C50.1046 51 51 50.1046 51 49V44"
            stroke="#6EE7B7"
            strokeOpacity="0.78"
            strokeWidth="2.3"
            strokeLinecap="round"
          />

          {/* Geometric Parking "P" bay glyph */}
          <path
            d="M23 45.5V19H35.5C41.299 19 46 23.2533 46 28.5C46 33.7467 41.299 38 35.5 38H28.5"
            stroke="#FFFFFF"
            strokeWidth="5.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />

          {/* Active live-bay beacon dot */}
          <circle cx="35.5" cy="28.5" r="3.4" fill={`url(#${accentGradId})`} />

          {/* Parking bay anchor line */}
          <path
            d="M21 48.5H31"
            stroke="#6EE7B7"
            strokeWidth="2.4"
            strokeLinecap="round"
          />
        </svg>
      </div>

      {showWordmark && (
        <span
          className={`font-display font-extrabold tracking-tight ${textSize} ${
            tone === 'light' ? 'text-white' : 'text-slate-900 dark:text-white'
          }`}
        >
          Park
          <span className="bg-gradient-to-r from-emerald-700 to-teal-600 bg-clip-text text-transparent dark:from-emerald-400 dark:to-teal-300">
            View
          </span>
        </span>
      )}
    </div>
  );
};
