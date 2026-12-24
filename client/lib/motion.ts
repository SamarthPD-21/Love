/** Motion tokens for framer-motion. The CSS twins live in globals.css. */
export const duration = {
  instant: 0.08,
  fast: 0.12,
  normal: 0.18,
  enter: 0.22,
  expressive: 0.32,
  celebrate: 0.42,
};

type Bezier = [number, number, number, number];
export const ease = {
  out: [0.22, 1, 0.36, 1] as Bezier,
  standard: [0.4, 0, 0.2, 1] as Bezier,
  in: [0.4, 0, 1, 1] as Bezier,
};

export const spring = {
  control: { type: "spring", stiffness: 480, damping: 38, mass: 0.8 } as const,
  affection: { type: "spring", stiffness: 360, damping: 24, mass: 0.8 } as const,
};
