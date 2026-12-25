// The made-up data has to hang together as real data does, or the pages show things that can't be.
import { describe, expect, it, vi } from "vitest";
import { sessionStart } from "../live";
import { matchState, type Match } from "../matches";
import type { Pool } from "../pools";
import { ManiaReplay, maniaWindows } from "../replay";
import { sitEvents, sittings, weekStart } from "../sittings";
import type { ChartData, History, MapRow, Play, Snapshot } from "../types";
import { makeCup } from "./cup";
import { dice, madeUpMd5 } from "./dice";
import { levelOf, Shelf } from "./maps";
import { maniaFrames } from "./replay";
import { resultOf } from "./results";
import { makeWeeks } from "./week";

// the backend and the page around it, which none of this needs
vi.mock("../api", () => ({ api: {}, asApiError: (e: unknown) => e }));
vi.mock("../store", () => ({ Emitter: class {}, events: { on: () => () => {} }, store: {}, flushPrefs: () => {} }));
vi.mock("../pools", () => ({ kindOfSlot: (_: unknown, slot: string) => ({ code: slot.replace(/\d+$/, ""), count: 1, mods: [] }) }));
vi.mock("../../ui/controls", () => ({ toast: () => {} }));

/** a Thursday afternoon */
const NOW = new Date(2026, 11, 24, 15, 30).getTime();
const DAY = 86_400_000;

/** 400 osu!mania 4K difficulties from 1.5 to 7.5 stars, every kind of slot among them, and 60 real plays of a while ago */
function library(): { snap: Snapshot; history: History; msd: Record<string, number[][]> } {
  const maps: MapRow[] = Array.from({ length: 400 }, (_, i) => {
    const sr = 1.5 + (i / 400) * 6;
    const objects = 500 + (i % 7) * 90;
    return {
      set: i, id: `map-${i}`, onlineId: 10_000 + i, version: `Hard ${i}`, mode: 3, status: i % 3 ? 1 : 0, sr, bpm: 180, length: 70_000 + (i % 9) * 18_000,
      objects, holds: Math.round(objects * [0.02, 0.05, 0.3, 0.6][i % 4]), hp: 8, cs: 4, od: 8, ar: 5, bg: `bg${i}`, ...(i % 10 ? {} : { category: "Jumpstream SV" }),
    };
  });
  const snap: Snapshot = {
    source: "lazer",
    sets: maps.map((_, i) => ({ id: `set-${i}`, onlineId: 500 + i, status: 1, title: `Song ${i}`, artist: "Someone", creator: "Mapper", bg: `bg${i}`, maps: [i] })),
    maps,
    collections: [],
    user: { name: "Player" },
    mania: {},
  };
  const plays: Play[] = Array.from({ length: 60 }, (_, i) => ({ map: `map-${150 + i}`, mode: 3, date: NOW - (70 + i) * DAY, rank: 4, acc: 0.955 + (i % 20) / 1000, score: 900_000, combo: 500, source: "lazer" }));
  const msd = Object.fromEntries(maps.map((m, i) => [m.id, Array.from({ length: 14 }, (_, r) => Array.from({ length: 8 }, (_, k) => (6 + 4 * m.sr) * (0.7 + r * 0.1) * (k === 0 ? 1 : 0.8 + 0.2 * ((i + k) % 3 === 0 ? 1 : 0.4))))]));
  return { snap, history: { plays, mostPlayed: [], stats: { mania: { pp: 4321 } as never }, beatmaps: [] }, msd };
}

const { snap, history, msd } = library();
const level = levelOf(snap, history, -1);
const weeks = makeWeeks({ snap, history, level, msd, now: NOW }, 7);

describe("how you play", () => {
  it("comes from the real passes", () => {
    expect(level.mode).toBe(3);
    expect(level.keys).toBe(4);
    expect(level.sr).toBeGreaterThan(3.7);
    expect(level.top).toBeGreaterThan(level.sr);
  });
  it("goes on without any", () => {
    expect(levelOf(snap, { ...history, plays: [] }, -1)).toMatchObject({ mode: 3, keys: 4 });
  });
});

describe("a result", () => {
  it("has judgements that come to its accuracy", () => {
    const roll = dice(1);
    for (const about of [0.86, 0.93, 0.97, 0.995]) {
      const r = resultOf({ mode: 3, objects: 900, holds: 100 }, about, roll);
      const n = Object.values(r.hits).reduce((a, b) => a + b, 0);
      expect(n).toBe(1000);
      const { perfect = 0, great = 0, good = 0, ok = 0, meh = 0 } = r.hits;
      expect((perfect * 305 + great * 300 + good * 200 + ok * 100 + meh * 50) / 305_000).toBeCloseTo(r.acc, 6);
      expect(Math.abs(r.acc - about)).toBeLessThan(0.02);
      expect(r.combo).toBeLessThanOrEqual(1000);
    }
  });
});

describe("the weeks", () => {
  it("are the same for a seed", () => {
    expect(makeWeeks({ snap, history, level, msd, now: NOW }, 7)).toEqual(weeks);
  });

  it("lie in the past, a try after the other", () => {
    const tries = [...weeks.tries].reverse();
    expect(tries.length).toBeGreaterThan(120);
    expect(tries[0].started).toBeGreaterThan(weekStart(weekStart(NOW) - DAY));
    tries.forEach((a, i) => {
      expect(a.ended).toBeGreaterThan(a.started);
      if (i) expect(a.started).toBeGreaterThan(tries[i - 1].ended);
    });
    expect(tries[tries.length - 1].ended).toBeLessThan(NOW);
    expect(Math.max(...weeks.plays.map((p) => p.date))).toBeLessThan(NOW);
  });

  it("has plays on each of the last seven days, and a session that's on", () => {
    const days = new Set(weeks.plays.filter((p) => p.date > NOW - 7 * DAY).map((p) => new Date(p.date).toDateString()));
    expect(days.size).toBeGreaterThanOrEqual(7);
    const start = sessionStart(weeks.live, NOW);
    expect(weeks.live.filter((p) => p.date >= start).length).toBeGreaterThan(6);
  });

  it("makes a try, a play and a replay of every pass", () => {
    const passes = weeks.tries.filter((a) => a.outcome === "pass");
    expect(weeks.live).toHaveLength(passes.length);
    expect(weeks.plays.filter((p) => !p.failed)).toHaveLength(passes.length);
    for (const p of weeks.live) expect(weeks.maps.get(p.md5)).toBe(p.map);
    // the pages put a play and its try together again
    const events = sitEvents(weeks.plays, weeks.tries.map((a) => ({ ...a, map: weeks.maps.get(a.md5) ?? null })), () => null, 0, NOW);
    expect(events).toHaveLength(weeks.tries.length);
    expect(sittings(events).length).toBeGreaterThan(9);
  });

  it("has every way a try can end, a pulse, and goals near and reached", () => {
    expect(new Set(weeks.tries.map((a) => a.outcome))).toEqual(new Set(["pass", "fail", "quit", "retry"]));
    expect(weeks.plays.some((p) => p.failed)).toBe(true);
    expect(weeks.tries.some((a) => a.heart && a.heart.hrv && a.heart.max > a.heart.min)).toBe(true);
    expect(weeks.goals.some((g) => g.done)).toBe(true);
    expect(weeks.goals.filter((g) => !g.done).length).toBeGreaterThan(1);
  });

  it("ends on the hard map's best pass", () => {
    const [last] = weeks.live;
    expect(last.rank).toBe("S");
    expect(last.accuracy).toBeGreaterThan(last.bestBefore!);
  });

  it("gets better on the hard map every time, whatever the seed and the moment", () => {
    // the week that's just begun, its last minutes, and a day with an hour less
    for (const now of [new Date(2026, 11, 21, 0, 20), new Date(2026, 11, 27, 23, 50), new Date(2027, 2, 28, 12)].map((d) => d.getTime())) {
      for (const seed of [1, 2, 3, 4]) {
        const w = makeWeeks({ snap, history, level, msd, now }, seed);
        const hard = w.live.filter((p) => p.map === w.live[0].map).map((p) => p.accuracy);
        expect(hard).toEqual([...hard].sort((a, b) => b - a));
        expect(hard[0]).toBeGreaterThan(0.95);
        expect(w.tries[0].ended).toBeLessThan(now);
        expect(w.goals.some((g) => g.done)).toBe(true);
        for (const g of w.goals) if (g.kind === "chart") expect(g.acc).toBeGreaterThan(g.start!);
      }
    }
  });

  it("never uses a real MD5's place", () => {
    expect(madeUpMd5("map-1")).toMatch(/^[0-9a-f]{32}$/);
    expect(new Set(snap.maps.map((m) => madeUpMd5(m.id))).size).toBe(snap.maps.length);
    expect(weeks.tries.every((a) => a.id! < 0)).toBe(true);
  });
});

describe("the tournament", () => {
  const suits = (kind: string, m: MapRow): boolean | null => (kind === "SV" ? !!m.category?.includes("SV") : kind === "LN" ? m.holds / m.objects > 0.4 : null);
  const cup = makeCup({ snap, history, level, now: NOW, suits }, 7);
  const stateOf = (m: Match) => {
    const pool = cup.pools.find((p) => p.id === m.poolId) as Pool;
    return matchState(m, (b) => pool.slots.find((s) => s.onlineId === b)?.slot ?? null, NOW);
  };

  it("fills its pools, no map twice", () => {
    expect(cup.pools).toHaveLength(3);
    const all = cup.pools.flatMap((p) => p.slots.map((s) => s.map));
    expect(all).toHaveLength(12 + 14 + 17);
    expect(new Set(all).size).toBe(all.length);
  });

  it("is over: every match has a winner, the final by the tiebreaker", () => {
    expect(cup.matches).toHaveLength(8);
    for (const m of cup.matches) {
      const s = stateOf(m);
      expect(s.status).toBe("done");
      expect(s.points[s.winner!]).toBe(s.firstTo);
      expect(m.result!.end!).toBeLessThan(NOW);
      // the maps played were in the pool, and nobody had banned them
      expect(s.games.every((g) => g.slot && !m.bans.some((b) => b.slot === g.slot))).toBe(true);
      expect(new Set(s.games.map((g) => g.slot)).size).toBe(s.games.length);
    }
    const final = stateOf(cup.matches[cup.matches.length - 1]);
    expect(final.points).toEqual({ red: 7, blue: 6 });
    expect(final.games[final.games.length - 1]).toMatchObject({ tiebreaker: true, slot: "TB" });
  });

  it("sends the winners on", () => {
    const winner = (i: number) => (stateOf(cup.matches[i]).winner === "red" ? cup.matches[i].red : cup.matches[i].blue);
    expect([cup.matches[4].red, cup.matches[4].blue]).toEqual([winner(0), winner(1)]);
    expect([cup.matches[5].red, cup.matches[5].blue]).toEqual([winner(2), winner(3)]);
    expect([cup.matches[7].red, cup.matches[7].blue]).toEqual([winner(4), winner(5)]);
  });
});

describe("a replay", () => {
  it("is judged about as the pass says", () => {
    // a stream with a hold every eighth note
    const notes: number[] = [];
    for (let i = 0; i < 900; i++) notes.push(2000 + i * 110, (i * 7) % 4, i % 8 ? 0 : 300);
    const holds = Math.ceil(900 / 8);
    const r = resultOf({ mode: 3, objects: 900, holds }, 0.955, dice(3));
    const frames = maniaFrames({ notes } as unknown as ChartData, 8, { id: "sample-1", mods: [], rate: null, statistics: r.hits });
    const replay = new ManiaReplay(notes, 4, frames, maniaWindows(8, [], 1));
    const { accuracy, counts } = replay.stats(Infinity);
    expect(Math.abs(accuracy - r.acc)).toBeLessThan(0.008);
    expect(counts.reduce((a, b) => a + b, 0)).toBe(900 + holds);
    expect(Math.abs(counts[5] - (r.hits.miss ?? 0))).toBeLessThan(6);
  });
});

describe("the shelf", () => {
  it("gives each set once and stops when it's empty", () => {
    const shelf = new Shelf(snap.maps.slice(0, 5), dice(1));
    const got = Array.from({ length: 6 }, () => shelf.take(3));
    expect(new Set(got.slice(0, 5)).size).toBe(5);
    expect(got[5]).toBeUndefined();
  });
});
