/* index.ts — test data over your own, to see the pages full (./switch.ts: only in builds for trying
 * things out, and only when it's switched on): two made-up weeks of plays up to now (./week.ts) and a
 * tournament that's over (./cup.ts).
 *
 * It sits between the pages and the backend: what they ask `api` for comes back with the made-up data
 * added. All of that is in memory and none of it is written anywhere. A made-up pool, match or goal can
 * be changed, and is as it was with the next start; your own save as always. One thing is held back:
 * a goal of yours that's only reached with the made-up plays isn't marked as reached. */
import { api } from "../api";
import type { Attempt } from "../attempts";
import type { Goal } from "../goals";
import type { Match, MatchPatch } from "../matches";
import { slotCodes, type Pool, type PoolSlot } from "../pools";
import { weekStart } from "../sittings";
import { store } from "../store";
import type { LivePlay, Snapshot } from "../types";
import { suits } from "../../views/pool-picker";
import { icon } from "../../ui/icons";
import { makeCup, type Cup } from "./cup";
import { hash } from "./dice";
import { levelOf } from "./maps";
import { maniaFrames } from "./replay";
import { say, switchSamples } from "./switch";
import { makeWeeks, type Made } from "./week";

const MANIA = 3;

interface World extends Cup {
  week: Made;
}

/** the backend itself */
let real: typeof api;
let made: Promise<World> | null = null;

/** The made-up data, made once: `snap` is the library when it's just been read. */
function world(snap?: Snapshot): Promise<World> {
  made ??= (async () => {
    const [lib, history] = await Promise.all([snap ?? real.getLibrary(), real.getHistory()]);
    const now = Date.now();
    const level = levelOf(lib, history, store.prefs.mode);
    const msd = level.mode === MANIA ? await real.msdRates(level.keys).catch(() => ({})) : {};
    // the same all week
    const seed = hash(String(weekStart(now)));
    return { week: makeWeeks({ snap: lib, history, level, msd, now }, seed), ...makeCup({ snap: lib, history, level, now, suits }, seed) };
  })();
  return made;
}

const newest = <T>(list: T[], when: (x: T) => number): T[] => list.sort((a, b) => when(b) - when(a));
const begun = (a: Attempt): number => a.started;
const poolIn = async (id: string): Promise<Pool | undefined> => (await world()).pools.find((p) => p.id === id);
const matchIn = async (id: string): Promise<Match | undefined> => (await world()).matches.find((m) => m.id === id);
const goalIn = async (id: string): Promise<Goal | undefined> => (await world()).week.goals.find((g) => g.id === id);
const playIn = async (id: string): Promise<LivePlay | undefined> => (await world()).week.live.find((p) => p.id === id);

/** The library with the made-up plays on it: when a map was last played, your best on it. */
async function library(): Promise<Snapshot> {
  const snap = await real.getLibrary();
  const { week } = await world(snap);
  const at = new Map(snap.maps.map((m) => [m.id, m]));
  for (const p of week.plays) {
    const m = at.get(p.map!);
    if (!m) continue;
    m.played = Math.max(m.played ?? 0, p.date);
    if (p.failed) continue;
    const b = m.best;
    m.best = { ...(b && b.score >= p.score ? b : { rank: p.rank, acc: p.acc, score: p.score }), plays: (b?.plays ?? 0) + 1, last: Math.max(b?.last ?? 0, p.date) };
  }
  return snap;
}

/** A change to a made-up pool's slots, put back in the pool's order. */
function setSlots(p: Pool, slots: PoolSlot[]): void {
  const order = slotCodes(p.categories);
  p.slots = slots.filter((s) => order.includes(s.slot)).sort((a, b) => order.indexOf(a.slot) - order.indexOf(b.slot));
}

function patchMatch(m: Match, patch: MatchPatch): void {
  const { at, firstPick, ...rest } = patch;
  Object.assign(m, rest, { updated: Date.now() });
  if (at !== undefined) m.at = at || undefined;
  if (firstPick !== undefined) m.firstPick = firstPick || undefined;
}

const overMine = (): Partial<typeof api> => ({
  getLibrary: library,

  // ── plays ───────────────────────────────────────────────────────────────
  async getHistory() {
    const [h, { week }] = await Promise.all([real.getHistory(), world()]);
    return { ...h, plays: newest([...h.plays, ...week.plays], (p) => p.date) };
  },
  async livePlays(since) {
    const [mine, { week }] = await Promise.all([real.livePlays(since), world()]);
    return newest([...mine, ...week.live.filter((p) => p.date >= since)], (p) => p.date);
  },
  livePlay: async (id) => (await playIn(id)) ?? real.livePlay(id),
  async liveReplay(id) {
    const p = await playIn(id);
    const map = p && store.snap?.maps.find((m) => m.id === p.map);
    if (!p || !map) return real.liveReplay(id);
    if (p.mode !== MANIA) throw { code: "sample", message: say("Made-up plays have a replay in osu!mania only.", "Erfundene Plays haben nur in osu!mania ein Replay.") };
    return { mode: p.mode, player: p.player, beatmapMd5: p.md5, frames: maniaFrames(await real.getChart(map.id), map.od, p) };
  },

  // ── tries ───────────────────────────────────────────────────────────────
  async mapByMd5(md5) {
    return (await world()).week.maps.get(md5) ?? real.mapByMd5(md5);
  },
  async attemptsForMap(md5, limit) {
    const { week } = await world();
    return week.maps.has(md5) ? week.tries.filter((a) => a.md5 === md5).slice(0, limit) : real.attemptsForMap(md5, limit);
  },
  async attemptsSince(since) {
    const [mine, { week }] = await Promise.all([real.attemptsSince(since), world()]);
    return newest([...mine, ...week.tries.filter((a) => a.started >= since)], begun);
  },
  async triesBetween(from, to) {
    const [mine, { week }] = await Promise.all([real.triesBetween(from, to), world()]);
    const more = week.tries.filter((a) => a.started >= from && a.started < to).map(({ md5, mode, started, ended, outcome, rate }) => ({ md5, mode, started, ended, outcome, rate, map: week.maps.get(md5) ?? null }));
    return [...mine, ...more].sort((a, b) => a.started - b.started);
  },
  async heartTries() {
    const [mine, { week }] = await Promise.all([real.heartTries(), world()]);
    const more = week.tries.flatMap(({ id, md5, mode, started, outcome, mods, heart: h }) =>
      h ? [{ id: id!, md5, mode, started, outcome, mods, avg: h.avg, max: h.max, min: h.min, fast: h.fast, hrv: h.hrv ?? null }] : [],
    );
    return [...mine, ...more];
  },

  // ── goals ───────────────────────────────────────────────────────────────
  async getGoals() {
    const [mine, { week }] = await Promise.all([real.getGoals(), world()]);
    return [...mine, ...structuredClone(week.goals)];
  },
  async putGoal(goal) {
    const g = await goalIn(goal.id);
    if (g) return void Object.assign(g, goal);
    // marked by lib/goals-store as the plays reach it: maybe only the made-up ones do
    if (!goal.done) await real.putGoal(goal);
  },
  async deleteGoal(id) {
    const { week } = await world();
    if (!week.goals.some((g) => g.id === id)) return real.deleteGoal(id);
    week.goals = week.goals.filter((g) => g.id !== id);
  },

  // ── pools ───────────────────────────────────────────────────────────────
  async getPools() {
    const [mine, { pools }] = await Promise.all([real.getPools(), world()]);
    return [...mine, ...structuredClone(pools)];
  },
  async updatePool(id, patch) {
    const p = await poolIn(id);
    if (!p) return real.updatePool(id, patch);
    Object.assign(p, patch);
    setSlots(p, p.slots);
  },
  async deletePool(id) {
    const w = await world();
    if (!w.pools.some((p) => p.id === id)) return real.deletePool(id);
    w.pools = w.pools.filter((p) => p.id !== id);
    w.matches = w.matches.filter((m) => m.poolId !== id);
  },
  async setPoolSlot(id, slot, map) {
    const p = await poolIn(id);
    if (!p) return real.setPoolSlot(id, slot, map);
    const onlineId = store.snap?.maps.find((m) => m.id === map)?.onlineId;
    setSlots(p, [...p.slots.filter((s) => s.slot !== slot && s.map !== map), { slot, map, onlineId, note: "" }]);
  },
  async setPoolSlotOnline(id, slot, link) {
    if (!(await poolIn(id))) return real.setPoolSlotOnline(id, slot, link);
    throw { code: "sample", message: say("The test tournament takes maps from your library only.", "Das Testturnier nimmt nur Maps aus deiner Bibliothek.") };
  },
  async clearPoolSlot(id, slot) {
    const p = await poolIn(id);
    if (!p) return real.clearPoolSlot(id, slot);
    setSlots(p, p.slots.filter((s) => s.slot !== slot));
  },
  async swapPoolSlots(id, a, b) {
    const p = await poolIn(id);
    if (!p) return real.swapPoolSlots(id, a, b);
    setSlots(p, p.slots.map((s) => ({ ...s, slot: s.slot === a ? b : s.slot === b ? a : s.slot })));
  },
  async setPoolSlotNote(id, slot, note) {
    const p = await poolIn(id);
    if (!p) return real.setPoolSlotNote(id, slot, note);
    setSlots(p, p.slots.map((s) => (s.slot === slot ? { ...s, note } : s)));
  },

  // ── matches ─────────────────────────────────────────────────────────────
  async getMatches() {
    const [mine, { matches }] = await Promise.all([real.getMatches(), world()]);
    return [...mine, ...structuredClone(matches)];
  },
  async createMatch(poolId, patch) {
    const w = await world();
    if (!w.pools.some((p) => p.id === poolId)) return real.createMatch(poolId, patch);
    const now = Date.now();
    const m: Match = { id: `sample-match-${now}`, poolId, red: "", blue: "", bestOf: 7, warmups: 0, bans: [], picks: [], note: "", created: now, updated: now };
    patchMatch(m, patch);
    w.matches.push(m);
    return m.id;
  },
  async updateMatch(id, patch) {
    const m = await matchIn(id);
    if (!m) return real.updateMatch(id, patch);
    patchMatch(m, patch);
  },
  async deleteMatch(id) {
    const w = await world();
    if (!w.matches.some((m) => m.id === id)) return real.deleteMatch(id);
    w.matches = w.matches.filter((m) => m.id !== id);
  },
  async setMatchRoom(id, link) {
    const m = await matchIn(id);
    if (!m) return real.setMatchRoom(id, link);
    const room = Number(/(\d+)\s*$/.exec(link)?.[1]) || undefined;
    if (room !== m.mpId) m.result = undefined;
    m.mpId = room;
  },
  async refreshMatch(id) {
    const m = await matchIn(id);
    if (!m) return real.refreshMatch(id);
    // osu! knows nothing of its room: it stays as it is
    m.fetched = Date.now();
    return structuredClone(m);
  },
});

/** Puts the made-up data over the backend's, and says so on a tag that hangs from the toolbar (in it there's
 * no room to spare), where it's switched off again. */
export function startSamples(app: HTMLElement): void {
  real = { ...api };
  Object.assign(api, overMine());
  const off = document.createElement("button");
  off.type = "button";
  off.className = "side-update";
  off.style.cssText = "--uc: var(--warning); position: absolute; top: 100%; left: 50%; height: 26px; margin: 0; padding: 0 12px 0 14px; translate: -50%";
  off.innerHTML = `<span>${say("Test data", "Testdaten")}</span>${icon("x", "side-update-ic")}`;
  off.dataset.tip = say("This week's plays and the Fumen Cup are made up.\nClick to go back to your own data.", "Die Plays dieser Woche und der Fumen Cup sind erfunden.\nKlick, und du siehst wieder deine eigenen Daten.");
  off.addEventListener("click", () => void switchSamples(false));
  app.querySelector(".toolbar")!.append(off);
}
