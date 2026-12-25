// The tours point at the pages by their classes, and a step whose element isn't there is left out without a
// word. So everything they point at has to be written somewhere in the pages.
import { describe, expect, it, vi } from "vitest";

vi.mock("../lib/store", () => ({ store: { prefs: { toursSeen: [] } }, setPrefs: () => {} }));
vi.mock("../lib/router", () => ({ goSection: () => {} }));
vi.mock("../ui/controls", () => ({ toast: () => {} }));
vi.mock("../ui/tour", () => ({ onPage: () => null, showTour: () => null, taken: () => false }));

const { TOUR_PAGES, TOURS } = await import("./tours");

const PAGES = Object.entries(import.meta.glob<string>(["../views/**/*.ts", "../ui/**/*.ts", "../main.ts", "!../**/*.test.ts", "!./tours.ts"], { query: "?raw", import: "default", eager: true }));
const source = PAGES.map(([, text]) => text).join("\n");

/** a class as one word of a class list, not as a part of a longer one */
const written = (cls: string): boolean => new RegExp(`(?<![\\w-])${cls}(?![\\w-])`).test(source);

describe("the tours", () => {
  it("finds the pages", () => expect(PAGES.length).toBeGreaterThan(40));

  for (const page of TOUR_PAGES) {
    const { ready, steps } = TOURS[page];
    it(`${page}: points at what's there`, () => {
      const missing: string[] = [];
      for (const sel of [ready, ...steps.flatMap((s) => s.at)]) {
        for (const [, cls] of sel.matchAll(/\.([a-z][\w-]*)/g)) if (!written(cls)) missing.push(`.${cls}`);
        for (const [, name, value] of sel.matchAll(/\[data-([\w-]+)="([\w-]+)"\]/g)) if (!source.includes(`data-${name}="${value}"`)) missing.push(`[data-${name}="${value}"]`);
      }
      expect(missing).toEqual([]);
    });

    it(`${page}: says it in a few words`, () => {
      expect(steps.length).toBeGreaterThan(2);
      for (const s of steps) {
        expect(s.title.length).toBeLessThan(30);
        expect(s.text.length).toBeLessThan(170);
        expect(s.text).toMatch(/[.!]$/);
        expect(`${s.title} ${s.text}`).not.toMatch(/—|–|--/);
      }
    });
  }
});
