import type { CSSProperties } from "react";

const HEARTS = [
  ["-26px", "-22px"],
  ["2px", "-34px"],
  ["28px", "-18px"],
];

/** One ring and three small hearts from the centre of its parent. A new beat restarts it, so taps never pile up. */
export function HugBurst({ beat }: { beat: number }) {
  if (!beat) return null;
  return (
    <span key={beat} aria-hidden="true" className="pointer-events-none absolute inset-0">
      <span className="hug-ring absolute inset-0 rounded-full border-2 border-primary" />
      {HEARTS.map(([x, y]) => (
        <span key={x} className="spark spark-heart" style={{ "--x": x, "--y": y } as CSSProperties}>
          ❤
        </span>
      ))}
    </span>
  );
}
