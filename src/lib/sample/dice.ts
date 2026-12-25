/* dice.ts — chance that comes out the same every time for a seed, so the made-up data stays put from one
 * start to the next. */

export interface Dice {
  /** 0 up to 1 */
  next(): number;
  between(a: number, b: number): number;
  /** a whole number, both ends included */
  whole(a: number, b: number): number;
  /** around `middle`, most of it within `spread` to both sides */
  near(middle: number, spread: number): number;
  chance(p: number): boolean;
  pick<T>(list: readonly T[]): T;
  shuffle<T>(list: readonly T[]): T[];
}

/** mulberry32 */
export function dice(seed: number): Dice {
  let a = seed >>> 0;
  const next = (): number => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const between = (x: number, y: number): number => x + (y - x) * next();
  const whole = (x: number, y: number): number => x + Math.floor(next() * (y - x + 1));
  return {
    next,
    between,
    whole,
    near: (middle, spread) => middle + spread * Math.sqrt(-2 * Math.log(1 - next())) * Math.cos(2 * Math.PI * next()),
    chance: (p) => next() < p,
    pick: (list) => list[Math.floor(next() * list.length)],
    shuffle: (list) => {
      const out = [...list];
      for (let i = out.length - 1; i > 0; i--) {
        const j = whole(0, i);
        [out[i], out[j]] = [out[j], out[i]];
      }
      return out;
    },
  };
}

/** A text as a number, for a seed (FNV-1a). */
export function hash(text: string, from = 0x811c9dc5): number {
  let h = from;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193) >>> 0;
  return h;
}

/** An MD5's 32 characters for a difficulty of the made-up plays. It isn't the real one, so what's
 * looked up by the real one (OBS, the tries kept) never meets a made-up try. */
export const madeUpMd5 = (id: string): string => [1, 2, 3, 4].map((n) => hash(`${n}${id}`).toString(16).padStart(8, "0")).join("");
