/**
 * Tiny 2D skeletal-animation helpers: vectors, forward kinematics for limbs
 * and an analytic two-bone IK solver. Everything is a pure function of its
 * inputs, so animation stays frame-deterministic.
 */
export type Vec = {x: number; y: number};

export const v = (x: number, y: number): Vec => ({x, y});
export const add = (a: Vec, b: Vec): Vec => ({x: a.x + b.x, y: a.y + b.y});
export const sub = (a: Vec, b: Vec): Vec => ({x: a.x - b.x, y: a.y - b.y});
export const scale = (a: Vec, s: number): Vec => ({x: a.x * s, y: a.y * s});
export const lerp = (a: Vec, b: Vec, t: number): Vec => ({x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t});
export const len = (a: Vec) => Math.hypot(a.x, a.y);
export const deg = (d: number) => (d * Math.PI) / 180;

/** Point at distance `length` from `from`, at `angle` (radians) measured from straight down, positive = towards +x. */
export const limb = (from: Vec, angle: number, length: number): Vec => ({
  x: from.x + Math.sin(angle) * length,
  y: from.y + Math.cos(angle) * length,
});

/**
 * Two-bone IK: returns the middle joint (elbow/knee) so that a chain of
 * lengths l1, l2 from `root` ends at `target` (clamped when out of reach).
 * `bendDown` picks the solution whose joint is lower on screen.
 */
export const solveIK = (root: Vec, target: Vec, l1: number, l2: number, bendDown = true): {joint: Vec; end: Vec} => {
  const d = sub(target, root);
  const dist = Math.min(Math.max(len(d), 1e-6), l1 + l2 - 1e-6);
  const dir = scale(d, 1 / Math.max(len(d), 1e-6));
  const end = add(root, scale(dir, dist));
  // Law of cosines for the angle at the root.
  const cosA = (l1 * l1 + dist * dist - l2 * l2) / (2 * l1 * dist);
  const a = Math.acos(Math.max(-1, Math.min(1, cosA)));
  const base = Math.atan2(dir.y, dir.x);
  const j1 = add(root, v(Math.cos(base + a) * l1, Math.sin(base + a) * l1));
  const j2 = add(root, v(Math.cos(base - a) * l1, Math.sin(base - a) * l1));
  const joint = bendDown ? (j1.y >= j2.y ? j1 : j2) : j1.y < j2.y ? j1 : j2;
  return {joint, end};
};

/** Rounded rectangle as a closed polygon (for shape morphing). */
export const roundedRect = (x0: number, y0: number, x1: number, y1: number, rTop: number, rBottom: number, steps = 10): [number, number][] => {
  const pts: [number, number][] = [];
  const arc = (cx: number, cy: number, r: number, a0: number, a1: number) => {
    for (let i = 0; i <= steps; i++) {
      const a = a0 + ((a1 - a0) * i) / steps;
      pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]);
    }
  };
  arc(x1 - rTop, y0 + rTop, rTop, -Math.PI / 2, 0); // top-right
  arc(x1 - rBottom, y1 - rBottom, rBottom, 0, Math.PI / 2); // bottom-right
  arc(x0 + rBottom, y1 - rBottom, rBottom, Math.PI / 2, Math.PI); // bottom-left
  arc(x0 + rTop, y0 + rTop, rTop, Math.PI, (3 * Math.PI) / 2); // top-left
  return pts;
};

export const circlePoly = (cx: number, cy: number, r: number, n = 48): [number, number][] =>
  new Array(n).fill(0).map((_, i) => {
    const a = (i / n) * Math.PI * 2 - Math.PI / 2;
    return [cx + Math.cos(a) * r, cy + Math.sin(a) * r];
  });
