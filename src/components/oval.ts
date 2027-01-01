// Geometry of the oval table (SeatOval.tsx): where the seats sit and the petals of the rim.

/** The seats next to the player start at this angle (degrees from the bottom), clear of his cards. */
const CLEAR = 52;

/** Angle (radians, clockwise on screen from the bottom) of the seat `k` places after the player's, at a table of `n`. */
export function seatAngle(k: number, n: number): number {
  if (k === 0) return 0;
  if (n === 2) return Math.PI;
  const first = Math.max(360 / n, CLEAR);
  return ((first + ((360 - 2 * first) * (k - 1)) / (n - 2)) * Math.PI) / 180;
}

/** SVG paths of the rim of a w × h oval: the outline of every petal and the brush stroke in it. */
export function ovalPetals(w: number, h: number, rail: number): { line: string; fill: string } {
  const n = Math.round((w + h) / 17);
  const rx = w / 2 - 6, ry = h / 2 - 6;
  const pt = (inset: number, t: number) => `${(w / 2 + (rx - inset) * Math.sin(t)).toFixed(1)} ${(h / 2 - (ry - inset) * Math.cos(t)).toFixed(1)}`;
  const petal = (t0: number, t1: number, base: number, belly: number, tip: number) => `M${pt(base, t0)}Q${pt(belly, t0)} ${pt(tip, (t0 + t1) / 2)}Q${pt(belly, t1)} ${pt(base, t1)}`;
  let line = '', fill = '';
  const d = (2 * Math.PI) / n;
  for (let i = 0; i < n; i++) {
    line += petal(d * i, d * (i + 1), rail, rail * .38, 1);
    fill += `${petal(d * (i + .27), d * (i + .73), rail * .92, rail * .5, rail * .28)}Z`;
  }
  return { line, fill };
}
