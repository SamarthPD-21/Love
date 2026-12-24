import { useId } from "react";

const HEART = "M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z";

/** The app mark (same drawing as app/icon.svg). Decorative: the name sits beside it. */
export function Logo({ className }: { className?: string }) {
  const gradient = useId();
  return (
    <svg viewBox="0 0 64 64" aria-hidden="true" focusable="false" className={className}>
      <defs>
        <linearGradient id={gradient} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#D9577F" />
          <stop offset="1" stopColor="#A82E5E" />
        </linearGradient>
      </defs>
      <rect width="64" height="64" rx="15" fill={`url(#${gradient})`} />
      <g transform="translate(32 32) scale(2.15) translate(-12 -12)">
        <path fill="#FDF6F0" d={HEART} />
        <path fill="#BE3A6E" transform="translate(12 11.6) scale(.42) translate(-12 -12)" d={HEART} />
      </g>
    </svg>
  );
}
