/* easing.ts — a CSS easing worked out by hand, for what has to be in step with one. */

/** When a cubic-bezier easing has come as far as `y` (0 to 1), as a part of its time. */
export function whenAt(y: number, [x1, y1, x2, y2]: readonly [number, number, number, number]): number {
  const at = (a: number, b: number, s: number) => 3 * a * s * (1 - s) ** 2 + 3 * b * s ** 2 * (1 - s) + s ** 3;
  let lo = 0;
  let hi = 1;
  for (let i = 0; i < 24; i++) {
    const s = (lo + hi) / 2;
    if (at(y1, y2, s) < y) lo = s;
    else hi = s;
  }
  return at(x1, x2, (lo + hi) / 2);
}
