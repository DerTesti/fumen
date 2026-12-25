import { describe, expect, it } from "vitest";
import { fill, RATIO, rise, triangle, type Triangle } from "./triangle-field";

/** the same numbers every time */
function seeded(seed = 7): () => number {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return s / 2147483647;
  };
}

describe("the triangles of a page's top band", () => {
  it("come in many sizes around a mean", () => {
    const random = seeded();
    const sizes = Array.from({ length: 2000 }, () => triangle(0, 100, random).size);
    const mean = sizes.reduce((a, b) => a + b, 0) / sizes.length;
    expect(mean).toBeGreaterThan(100);
    expect(mean).toBeLessThan(120);
    expect(Math.min(...sizes)).toBeGreaterThanOrEqual(10);
    expect(Math.max(...sizes)).toBeGreaterThan(180);
  });

  it("rise, the big ones faster", () => {
    const field: Triangle[] = [
      { x: 0.2, y: 400, size: 200, shade: 0 },
      { x: 0.5, y: 400, size: 100, shade: 0 },
      { x: 0.8, y: 400, size: 20, shade: 0 },
      { x: 0.9, y: 400, size: 45, shade: 0 },
    ];
    rise(field, 1, 640);
    const moved = field.map((t) => 400 - t.y);
    expect(moved[0]).toBeCloseTo(moved[1] * 2);
    expect(moved[1]).toBeGreaterThan(moved[2]);
    // nothing slower than half of scale 1
    expect(moved[2]).toBeCloseTo(moved[3]);
    expect(moved[2]).toBeGreaterThan(0);
  });

  it("come back in at the bottom once they've left at the top", () => {
    const field: Triangle[] = [{ x: 0.5, y: -100 * RATIO + 0.1, size: 100, shade: 0.4 }];
    rise(field, 0.1, 640, () => 0.25);
    expect(field[0]).toEqual({ x: 0.25, y: 640, size: 100, shade: 0.4 });
  });

  it("stay where they are when the band grows, and fill what's new", () => {
    const random = seeded();
    const field = fill([], 1400, 640, 0, random);
    expect(field.length).toBeGreaterThan(100);
    const taller = fill(field, 1400, 1000, 640, random);
    expect(taller.slice(0, field.length)).toEqual(field);
    expect(taller.length / field.length).toBeCloseTo(1000 / 640, 1);
    expect(taller.slice(field.length).every((t) => t.y >= 640 && t.y <= 1000)).toBe(true);
  });

  it("thin out from the bottom when it shrinks", () => {
    const field = fill([], 1400, 1000, 0, seeded());
    const less = fill(field, 1400, 640, 1000, seeded(3));
    expect(less.every((t) => t.y <= 640)).toBe(true);
    expect(less.length / field.length).toBeCloseTo(0.64, 1);
  });
});
