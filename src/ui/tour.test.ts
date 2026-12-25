// Where a tour's card stands beside what it explains (the rest of it is all movement on screen).
import { describe, expect, it } from "vitest";
import { placeCard, type Box } from "./tour";

const W = 1600;
const H = 900;
const w = 372;
const h = 180;
const box = (left: number, top: number, width: number, height: number): Box => ({ left, top, width, height });

/** the card's place, and that it covers nothing of what it explains */
function at(light: Box, width = W, height = H): { x: number; y: number; clear: boolean } {
  const p = placeCard(light, w, h, width, height);
  return { ...p, clear: p.x + w <= light.left || p.x >= light.left + light.width || p.y + h <= light.top || p.y >= light.top + light.height };
}

describe("a tour's card", () => {
  it("stands under what's wide, over it at the window's bottom", () => {
    expect(at(box(0, 0, 700, 50))).toEqual({ x: 164, y: 66, clear: true });
    expect(at(box(600, 760, 400, 60))).toEqual({ x: 614, y: 564, clear: true });
  });

  it("stands beside what's tall, on the side with room", () => {
    expect(at(box(4, 50, 232, 760))).toMatchObject({ x: 252, clear: true });
    expect(at(box(1240, 60, 280, 520))).toMatchObject({ x: 852, clear: true });
  });

  it("never leaves the window", () => {
    for (const light of [box(4, 4, 40, 40), box(1556, 4, 40, 40), box(4, 856, 40, 40), box(1556, 856, 40, 40), box(4, 4, 1592, 892)])
      for (const [vw, vh] of [[W, H], [1000, 640]]) {
        const p = at(light, vw, vh);
        expect(p.x).toBeGreaterThanOrEqual(14);
        expect(p.y).toBeGreaterThanOrEqual(14);
        expect(p.x + w).toBeLessThanOrEqual(vw - 14);
        expect(p.y + h).toBeLessThanOrEqual(vh - 14);
      }
  });

  it("lies over the lower right of what fills the window", () => {
    expect(at(box(4, 4, 1592, 892))).toEqual({ x: 1208, y: 700, clear: false });
  });
});
