import { describe, expect, it } from "vitest";
import { isOld } from "./unveil-state";

describe("who sees the new design come", () => {
  it("is whoever last ran a version before 1.6", () => {
    for (const v of ["0.7.9", "1.0.0", "1.5.8", "1.3.21"]) expect(isOld(v), v).toBe(true);
    for (const v of ["1.6.0", "1.6.1", "1.10.0", "2.0.0"]) expect(isOld(v), v).toBe(false);
  });
  it("isn't somebody new", () => {
    expect(isOld(null)).toBe(false);
    expect(isOld("")).toBe(false);
  });
});
