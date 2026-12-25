/* triangle-field.ts — osu!'s triangles rising through a page's top band: where each one is and how
 * it moves. The rules are lazer's (osu.Game/Graphics/Backgrounds/Triangles.cs, MIT, ppy Pty Ltd):
 * sizes spread around a mean, a shade of its own for each, the big ones faster than the small ones,
 * and one that has left at the top comes back in under the bottom edge. ui/band-triangles.ts draws
 * them. */

/** one triangle: `x` 0–1 across the band (its middle), `y` its tip in px from the top */
export interface Triangle {
  x: number;
  y: number;
  /** its width, px */
  size: number;
  /** 0–1, between the faintest and the strongest */
  shade: number;
}

/** an equilateral triangle's height for a width of 1 */
export const RATIO = 0.866;

/** lazer's numbers: a triangle's width at scale 1 (px), how fast that one rises (px/s), and the
 * slowest any of them gets, as a scale */
const SIZE = 100;
const VELOCITY = 50;
const SLOWEST = 0.5;
/** lazer's TriangleScale for the bands here: about 110 px wide on average */
const SCALE = 2.2;
/** triangles per px², about half of what lazer puts there: words and numbers stand on them */
const DENSITY = (0.002 / (SCALE * SCALE)) * 0.52;

type Random = () => number;

/** A new triangle with its tip somewhere between two heights. */
export function triangle(from: number, to: number, random: Random = Math.random): Triangle {
  // normally distributed around half the scale, as in lazer (Box–Muller; 1 - x keeps log(0) out)
  const normal = Math.sqrt(-2 * Math.log(1 - random())) * Math.sin(2 * Math.PI * (1 - random()));
  const scale = Math.max(SCALE * (0.5 + 0.16 * normal), 0.1);
  return { x: random(), y: from + random() * (to - from), size: SIZE * scale, shade: random() };
}

/** The field for a band this big: as many triangles as belong there. What's already in it stays
 * where it is; `was` is the height it was filled for so far. */
export function fill(field: Triangle[], width: number, height: number, was: number, random: Random = Math.random): Triangle[] {
  const want = Math.round(width * height * DENSITY);
  const kept = field.filter((t) => t.y <= height).slice(0, want);
  // the part that's new at the bottom first, else anywhere (a tip can be above the top edge)
  const from = field.length && height > was ? was : -SIZE * SCALE * 0.5 * RATIO;
  while (kept.length < want) kept.push(triangle(from, height, random));
  return kept;
}

/** Moves the field on by `dt` seconds (less than real time while it comes to a stop). */
export function rise(field: Triangle[], dt: number, height: number, random: Random = Math.random): void {
  for (const t of field) {
    t.y -= (dt * VELOCITY * Math.max(SLOWEST, t.size / SIZE)) / SCALE;
    if (t.y + t.size * RATIO < 0) {
      t.y = height;
      t.x = random();
    }
  }
}
