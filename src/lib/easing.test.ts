import { describe, expect, it } from "vitest";
import { whenAt } from "./easing";

describe("whenAt", () => {
  it("is the inverse of the easing", () => {
    expect(whenAt(0.3, [0, 0, 1, 1])).toBeCloseTo(0.3, 2);
    expect(whenAt(0.5, [0.42, 0, 0.58, 1])).toBeCloseTo(0.5, 3);
    expect(whenAt(0, [0.72, 0, 0.18, 1])).toBeCloseTo(0, 2);
    expect(whenAt(1, [0.72, 0, 0.18, 1])).toBeCloseTo(1, 2);
  });
});
