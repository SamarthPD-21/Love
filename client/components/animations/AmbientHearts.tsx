"use client";

import { useEffect, useState } from "react";
import { useReducedMotion } from "framer-motion";

// left %, size px, seconds, head start in seconds, sideways drift px
const HEARTS = [
  [6, 14, 28, 4, 24],
  [27, 18, 34, 22, -30],
  [52, 12, 26, 13, 18],
  [74, 16, 32, 29, -22],
  [93, 13, 30, 8, -16],
];

/** A few slow hearts behind the page. They rest while the tab is hidden. */
export function AmbientHearts() {
  const reduced = useReducedMotion();
  const [hidden, setHidden] = useState(false);
  useEffect(() => {
    const update = () => setHidden(document.hidden);
    update();
    document.addEventListener("visibilitychange", update);
    return () => document.removeEventListener("visibilitychange", update);
  }, []);
  if (reduced) return null;

  return (
    <div className="heart-field pointer-events-none fixed inset-0 -z-10 overflow-hidden" aria-hidden="true">
      {HEARTS.map(([left, size, seconds, start, drift]) => (
        <span
          key={left}
          className="heart-particle"
          style={
            {
              left: `${left}%`,
              fontSize: size,
              animationDuration: `${seconds}s`,
              animationDelay: `-${start}s`,
              animationPlayState: hidden ? "paused" : "running",
              "--heart-drift": `${drift}px`,
            } as React.CSSProperties
          }
        >
          ♥
        </span>
      ))}
    </div>
  );
}
