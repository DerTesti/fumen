// Several starts of Fumen one after another: what the first one settles has to hold for all that come after.
import { beforeEach, describe, expect, it, vi } from "vitest";

const disk = vi.hoisted(() => ({ settings: {} as { termsAsked?: boolean; ui: Record<string, unknown> }, version: null as string | null, newLook: null as string | null }));
vi.mock("./api", () => ({
  api: { updateSettings: async (p: { ui: object }) => (disk.settings = { ...disk.settings, ui: { ...disk.settings.ui, ...p.ui } }) },
}));
vi.stubGlobal("window", globalThis);
vi.stubGlobal("localStorage", {
  getItem: (k: string) => (k === "fumen.seenVersion" ? disk.version : k === "fumen.newLook" ? disk.newLook : null),
  setItem: (k: string, v: string) => void (k === "fumen.seenVersion" && (disk.version = v)),
});

const { newSinceLastRun } = await import("./changelog");
const { settleFirstStart, settleNewLook } = await import("./first-start");
const { flushPrefs, loadPrefs, setPrefs, store } = await import("./store");

const PAGES = ["home", "library", "skills"];

/** One start, and what's saved while Fumen is open: the terms' answer and the version by itself, `then` on top. */
async function start(then: Parameters<typeof setPrefs>[0] = {}): Promise<{ seen: string[]; style: string }> {
  loadPrefs(structuredClone(disk.settings) as unknown as Parameters<typeof loadPrefs>[0]);
  settleFirstStart(PAGES);
  const now = { seen: [...store.prefs.toursSeen], style: store.prefs.visualizer.style };
  setPrefs(then);
  await flushPrefs();
  disk.settings.termsAsked = true;
  newSinceLastRun("1.6.0", true);
  return now;
}

/** what's on the computer before the first start */
const before = (ui: Record<string, unknown>, version: string | null, termsAsked = false): void => void Object.assign(disk, { settings: { termsAsked, ui }, version });

beforeEach(() => before({}, null));

describe("somebody new", () => {
  it("gets the tours, and goes on with them another day", async () => {
    expect((await start({ defaultsApplied: true })).seen).toEqual([]);
    expect((await start({ toursSeen: ["home"] })).seen).toEqual([]);
    expect((await start()).seen).toEqual(["home"]);
  });

  it("gets them too when the first start ended before the import", async () => {
    await start();
    expect((await start({ defaultsApplied: true })).seen).toEqual([]);
  });

  it("starts with Stage and keeps it", async () => {
    for (const then of [{ defaultsApplied: true }, { volume: 0.4 }, {}, {}]) expect((await start(then)).style).toBe("stage");
  });
});

describe("who had Fumen before", () => {
  it("gets no tours, with a library or only opened once", async () => {
    for (const old of [() => before({ defaultsApplied: true, mode: 3 }, "1.5.8", true), () => before({ defaultsApplied: true }, null), () => before({}, "1.5.8"), () => before({}, null, true)]) {
      old();
      expect((await start()).seen).toEqual(PAGES);
      expect((await start()).seen).toEqual(PAGES);
    }
  });

  it("keeps the visualizer they had", async () => {
    before({ defaultsApplied: true }, "1.5.8", true);
    for (let i = 0; i < 3; i++) expect((await start()).style).toBe("spectrum");
    before({ defaultsApplied: true, visualizer: { style: "ring", bars: 96 } }, "1.5.8", true);
    for (let i = 0; i < 3; i++) expect((await start()).style).toBe("ring");
    expect(store.prefs.visualizer.bars).toBe(96);
  });
});

describe("the first start of the new design", () => {
  const accent = (saved: string | null, newLook: string | null): string => {
    Object.assign(disk, { newLook });
    loadPrefs({ termsAsked: true, ui: saved ? { accentMode: saved } : {} } as unknown as Parameters<typeof loadPrefs>[0]);
    settleNewLook();
    return store.prefs.accentMode;
  };
  it("has the pages' colours, unless a fixed one was picked", () => {
    expect(accent("dynamic", "started")).toBe("section");
    expect(accent(null, "started")).toBe("section");
    expect(accent("fixed", "started")).toBe("fixed");
  });
  it("leaves alone what's picked later on", () => {
    expect(accent("dynamic", "done")).toBe("dynamic");
    expect(accent("dynamic", null)).toBe("dynamic");
  });
});
