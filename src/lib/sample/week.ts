/* week.ts — two made-up weeks of plays up to a moment ago, on difficulties out of your own library and at
 * about your own level (./maps.ts): sittings on nearly every day that warm up, get harder and cool down,
 * restarts, fails and passes, one map worked at over days until it falls and one that hasn't yet, a few
 * passes that raise your skills, your pulse along the way, and goals that came closer.
 *
 * It hangs together as a real week does: a pass is a try (lib/attempts), a play in the history and a
 * play with a replay (lib/live) at once, and its judgements come to its accuracy. */
import type { Attempt, Outcome } from "../attempts";
import type { Goal, GoalSkill } from "../goals";
import { summarize, type HeartTrack } from "../heart-stats";
import { dayShift, weekShift, weekStart } from "../sittings";
import { bestPerChart, skills } from "../skills";
import type { History, LivePlay, MapRow, Play, Snapshot } from "../types";
import { dice, madeUpMd5, type Dice } from "./dice";
import { Shelf, usable, type Level } from "./maps";
import { RANK_NAMES, resultOf, type Result } from "./results";

const MANIA = 3;
const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** when you play on a day of the week, Monday first: the hour and for how many minutes */
const DAYS: readonly (readonly (readonly [number, number])[])[] = [
  [[17.4, 30], [21.2, 35]],
  [[20.1, 45]],
  [[22.2, 25]],
  [[18.6, 55]],
  [[16.8, 25], [20.9, 60]],
  [[14.3, 45], [20.4, 75]],
  [[11.6, 30], [16.7, 55]],
];
/** the first of the two weeks has a day without a play (0: Monday), and a little less of everything */
const DAY_OFF = 1;
const FIRST_WEEK = 0.85;
/** the sitting that's on now: how long ago it began and how long ago its last play was */
const BEGAN = 58 * MINUTE;
const ENDED = 3 * MINUTE;
/** no other sitting this shortly before it: it would be the same session */
const APART = 90 * MINUTE;

export interface Made {
  /** newest first, all three */
  plays: Play[];
  live: LivePlay[];
  tries: Attempt[];
  goals: Goal[];
  /** the made-up MD5s' difficulties (library ids) */
  maps: Map<string, string>;
}

export interface Material {
  snap: Snapshot;
  history: History;
  level: Level;
  /** Etterna's MSD by difficulty at 0.7× … 2.0× (api.msdRates); empty outside osu!mania */
  msd: Record<string, number[][]>;
  now: number;
}

interface Sitting {
  from: number;
  to: number;
  /** in the week before this one */
  before: boolean;
  /** the one that's on now */
  last: boolean;
}

/** A visit to a map: the tries at it, one after the other. */
interface Visit {
  map: MapRow;
  ends: Outcome[];
  /** the accuracy it's good for, 0–1 */
  acc: number;
  /** its pass is the best on the map so far, and at least this good */
  least?: number;
  /** the place in the song it goes wrong at, 0–1 (none: anywhere) */
  spot?: number;
  mods?: string[];
  rate?: number;
}

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
const round2 = (v: number): number => Math.round(v * 100) / 100;

/** The sittings of the week before and of this one up to now, oldest first. */
function sittings(now: number, roll: Dice): Sitting[] {
  const out: Sitting[] = [];
  const monday = weekShift(now, -1);
  const begins = now - BEGAN;
  for (let d = 0; d < 14; d++) {
    const before = d < 7;
    for (const [hour, minutes] of DAYS[d % 7]) {
      const from = dayShift(monday, d) + (hour + roll.between(-0.4, 0.4)) * HOUR;
      const to = from + minutes * MINUTE * roll.between(0.85, 1.2) * (before ? FIRST_WEEK : 1);
      if (d !== DAY_OFF && to < begins - APART) out.push({ from, to, before, last: false });
    }
  }
  out.push({ from: begins, to: now - ENDED, before: false, last: true });
  return out;
}

/** The MSD at a rate, between the rates it's known at. */
function msdAt(rows: number[][], rate: number): number[] {
  const x = clamp((rate - 0.7) / 0.1, 0, rows.length - 1);
  const i = Math.min(rows.length - 2, Math.floor(x));
  return rows[i].map((v, k) => v + (rows[i + 1][k] - v) * (x - i));
}

/** Etterna's count of an accuracy, and what a pass at it is worth of the chart's MSD (as real passes
 * are: all of it at 93%, a twelfth more from 96.5% on) */
const wifeOf = (acc: number): number => Math.max(0, acc - 0.012);
const worthOf = (acc: number): number => 1 + (Math.min(wifeOf(acc), 0.965) - 0.93) * 2.3;

/** Your pulse over a try: up from rest as it goes on, most where it's hard; and the beats' spacing, which
 * gets even where it's tense. `effort`: 0 easy … 1 all you've got. */
function pulse(a: Attempt, rest: number, effort: number, spot: number, roll: Dice): HeartTrack | null {
  const from = Math.max(0, (a.firstObject ?? 0) - 1500);
  const length = Math.max(1, (a.lastObject ?? 0) - from);
  const samples: [number, number][] = [];
  const beats: [number, number][] = [];
  let bpm = rest;
  let beat = from;
  for (let at = from; at < a.reached; at += SECOND * a.rate) {
    const x = (at - from) / length;
    const tense = Math.exp(-(((x - spot) / 0.09) ** 2));
    const goal = rest + 6 + effort * (12 + 20 * x + 22 * tense);
    bpm += (goal - bpm) * 0.09 + roll.near(0, 0.8);
    samples.push([Math.round(at), Math.round(bpm)]);
    const uneven = 17 - 11 * tense * effort;
    while (beat < at + SECOND * a.rate) {
      const gap = 60_000 / bpm + roll.near(0, uneven);
      beat += gap * a.rate;
      beats.push([Math.round(beat), Math.round(gap)]);
    }
  }
  return summarize(samples, { a: from + length * 0.52, b: from + length * 0.7 }, beats);
}

export function makeWeeks(m: Material, seed: number): Made {
  const { snap, history, level, msd, now } = m;
  const roll = dice(seed);
  const shelf = new Shelf(usable(snap, history, level, now), roll);
  /** your best accuracy on the difficulties you've really passed */
  const real = new Map<string, number>();
  for (const p of history.plays) if (p.map && !p.failed) real.set(p.map, Math.max(real.get(p.map) ?? 0, p.acc));

  const out: Made = { plays: [], live: [], tries: [], goals: [], maps: new Map() };
  /** …and with the made-up passes so far */
  const best = new Map(real);
  const player = snap.user?.name ?? history.player?.name ?? "Player";

  // ── a try, and what comes of it ─────────────────────────────────────────

  const rated = (map: MapRow, rate: number, acc: number): Pick<Play, "wife" | "ssr"> => {
    const rows = msd[map.id];
    return rows?.length ? { wife: wifeOf(acc), ssr: msdAt(rows, rate).map((v) => round2(v * worthOf(acc))) } : {};
  };

  const tryAt = (v: Visit, outcome: Outcome, from: number, strap: number | null): number => {
    const { map } = v;
    const rate = v.rate ?? 1;
    const pass = outcome === "pass";
    const md5 = madeUpMd5(map.id);
    out.maps.set(md5, map.id);
    const firstObject = roll.whole(900, 3200);
    const lastObject = Math.round(firstObject + map.length);
    // a restart comes early, a fail where it's hard, leaving anywhere before that
    const share =
      outcome === "retry" ? roll.between(0.03, 0.22) : outcome === "fail" ? clamp((v.spot ?? roll.between(0.3, 0.9)) + roll.near(0, 0.015), 0.1, 0.97) : roll.between(0.12, v.spot ?? 0.6);
    const reached = pass ? lastObject : Math.round(firstObject + map.length * share);
    const started = Math.round(from + roll.between(4, 9) * SECOND);
    const ended = Math.round(started + (reached - Math.max(0, firstObject - 1500)) / rate + (pass ? 1500 : outcome === "fail" ? 2500 : 300));
    let r: Result = resultOf(map, pass ? v.acc : v.acc - roll.between(0.005, 0.035), roll);
    // a result has its luck: one that has to be the best yet is rolled again until it is, a bit better every time
    const floor = pass && v.least !== undefined ? Math.max(v.least, (best.get(map.id) ?? 0) + 0.001) : 0;
    for (let up = 0.001; r.acc < floor && up < 0.06; up += 0.001) r = resultOf(map, Math.min(0.999, v.acc + up), roll);
    const misses = pass ? (r.hits.miss ?? 0) : outcome === "fail" ? roll.whole(14, 32) : roll.whole(1, 7);
    // most of them where it goes wrong: around the spot, or right before the end of the try
    const wrong = pass ? firstObject + map.length * (v.spot ?? 0.62) : reached;
    const missesAt = Array.from({ length: misses }, () =>
      Math.round(clamp(roll.chance(pass ? 0.5 : 0.75) ? wrong - Math.abs(roll.near(0, 2600)) : roll.between(firstObject, reached), firstObject, reached)),
    ).sort((x, y) => x - y);
    const a: Attempt = {
      // below zero: made up. What goes out of Fumen (views/obs-feed) leaves those out
      id: -(out.tries.length + 1),
      md5,
      mode: map.mode,
      client: "lazer",
      started,
      ended,
      outcome,
      reached,
      failedAt: outcome === "fail" ? reached : null,
      firstObject,
      lastObject,
      accuracy: r.acc,
      score: pass ? r.score : Math.round(r.score * share),
      maxCombo: pass ? r.combo : Math.max(20, Math.round(r.total * share * roll.between(0.35, 0.8))),
      misses,
      missesAt,
      mods: (v.mods ?? []).join(""),
      rate,
      pp: null,
      scoreId: null,
      rank: pass ? RANK_NAMES[r.rank] : null,
    };
    if (strap !== null) a.heart = pulse(a, strap, clamp((map.sr * rate - level.sr + 1.3) / 2.4, 0.1, 1), v.spot ?? 0.62, roll);
    out.tries.push(a);
    if (pass) passed(v, a, r);
    // osu! keeps the fails of the last day, so only some are in the history
    else if (outcome === "fail" && roll.chance(0.6))
      out.plays.push({ map: map.id, beatmapId: map.onlineId, mode: map.mode, date: ended, rank: -1, acc: r.acc, score: a.score, combo: a.maxCombo, hits: { ...r.hits, miss: misses }, failed: true, source: "osu", ...(v.mods ? { mods: v.mods, rate } : {}) });
    return ended;
  };

  const passed = (v: Visit, a: Attempt, r: Result): void => {
    const { map } = v;
    const set = snap.sets[map.set];
    const date = a.ended + 400;
    const rate = v.rate;
    const ranked = map.status === 1 || map.status === 2;
    const pp = ranked && map.mode === MANIA ? round2(8 * Math.max(map.sr - 0.15, 0.05) ** 2.2 * Math.max(0, 5 * r.acc - 4) * (1 + 0.1 * Math.min(1, r.total / 1500))) : undefined;
    out.plays.push({
      map: map.id,
      beatmapId: map.onlineId,
      mode: map.mode,
      date,
      rank: r.rank,
      acc: r.acc,
      score: r.score,
      combo: r.combo,
      hits: r.hits,
      source: map.status > 0 ? "both" : "lazer",
      ...(pp ? { pp } : {}),
      ...(v.mods ? { mods: v.mods, rate } : {}),
      ...rated(map, rate ?? 1, r.acc),
    });
    out.live.push({
      id: `sample-${-a.id!}`,
      md5: a.md5,
      mode: map.mode,
      player,
      date,
      accuracy: r.acc,
      rank: RANK_NAMES[r.rank],
      score: r.score,
      combo: r.combo,
      mods: v.mods ?? [],
      rate: rate ?? null,
      statistics: r.hits,
      maximumStatistics: map.mode === MANIA ? { perfect: r.total } : { great: r.total },
      map: map.id,
      title: set.title,
      artist: set.artist,
      version: map.version,
      set: set.id,
      setOnline: set.onlineId && set.onlineId > 0 ? set.onlineId : null,
      stars: map.sr,
      length: map.length,
      bestBefore: best.get(map.id) ?? null,
    });
    best.set(map.id, Math.max(best.get(map.id) ?? 0, r.acc));
  };

  const visit = (v: Visit, from: number, strap: number | null): number => {
    let at = from;
    for (const outcome of v.ends) at = tryAt(v, outcome, at, strap) + roll.between(1, 4) * SECOND;
    return at;
  };
  /** about how long a visit takes */
  const lasts = (v: Visit): number => v.ends.length * 10 * SECOND + v.ends.reduce((ms, o) => ms + (v.map.length / (v.rate ?? 1)) * (o === "pass" ? 1.05 : o === "retry" ? 0.2 : 0.7), 0);

  // ── what gets played ────────────────────────────────────────────────────

  /** an accuracy for a difficulty: your usual one, less where it's harder than your usual */
  const accOn = (stars: number): number => clamp(level.acc - (stars - level.sr) * 0.021 + roll.near(0, 0.006), 0.84, 0.9985);

  /** the next map, `x` of the way through a sitting (0–1) */
  const next = (x: number): Visit | null => {
    const warm = x < 0.16;
    const hard = x > 0.5 && x < 0.88 && roll.chance(0.55);
    const stars = warm ? level.sr - roll.between(0.7, 1.3) : hard ? roll.near(level.top, 0.25) : roll.near(level.sr + 0.1, 0.35);
    // now and then a map at another speed, as hard as the others at it
    const rate = warm ? undefined : roll.chance(0.1) ? roll.pick([1.05, 1.1, 1.15, 1.2]) : roll.chance(0.05) ? 0.9 : undefined;
    const sr = stars / (rate ?? 1);
    // some you know already, so there's a best to beat
    const map = (roll.chance(0.4) ? shelf.take(sr, (x) => real.has(x.id)) : undefined) ?? shelf.take(sr);
    if (!map) return null;
    const early: Outcome = roll.chance(0.5) ? "quit" : "retry";
    const luck = roll.next();
    const ends: Outcome[] =
      warm || luck < 0.6 ? ["pass"] : luck < 0.76 ? [early, "pass"] : luck < 0.86 ? [early] : roll.chance(hard ? 0.5 : 0.4) ? ["fail"] : hard ? ["fail", "pass"] : ["retry", "retry", "pass"];
    return { map, ends, acc: accOn(stars), ...(rate ? { rate, mods: [rate > 1 ? "DT" : "HT"] } : {}) };
  };

  // the map that falls in the end, and the one that hasn't yet
  const wall = shelf.take(level.top + 0.2, (x) => x.length < 150_000);
  const cliff = shelf.take(level.top + 0.7, (x) => x.length < 150_000);
  const spot = roll.between(0.6, 0.72);
  // …it goes better every time, and gets over 95% at last (in osu!mania that's an S)
  const goal = Math.max(0.952, level.acc - 0.014);
  const wallVisits: Visit[] = wall
    ? [
        { map: wall, ends: ["retry", "fail", "quit"], acc: goal - 0.04, spot },
        { map: wall, ends: ["fail", "retry", "fail", "pass"], acc: goal - 0.028, least: 0, spot },
        { map: wall, ends: ["retry", "quit", "fail"], acc: goal - 0.02, spot },
        { map: wall, ends: ["quit", "retry", "pass"], acc: goal - 0.014, least: 0, spot },
      ]
    : [];
  const lastVisit: Visit | null = wall ? { map: wall, ends: ["fail", "retry", "quit", "pass"], acc: goal + 0.002, least: 0.951, spot } : null;
  const cliffVisit = (): Visit | null => (cliff ? { map: cliff, ends: roll.pick<Outcome[]>([["fail"], ["quit", "fail"], ["fail", "retry", "fail"], ["retry", "quit"]]), acc: level.acc - 0.05, spot: 0.38 } : null);
  // one you passed before and now beat clearly: the goal that's reached
  const known = shelf.take(level.sr, (x) => (real.get(x.id) ?? 1) < 0.982);
  const knownVisit: Visit | null = known ? { map: known, ends: ["retry", "pass"], acc: real.get(known.id)! + 0.012, least: real.get(known.id)! + 0.006 } : null;
  const lifts = liftsOf(m, shelf, roll);

  const plan = sittings(now, roll);
  // this week's passes that raise a skill, one a sitting, and the last of them in the week before
  const later = plan.filter((s) => !s.before);
  const liftIn = new Map<Sitting, Visit[]>();
  lifts.forEach((v, i) => {
    const s = i < lifts.length - 2 ? later[i % later.length] : plan[(i * 3) % plan.length];
    liftIn.set(s, [...(liftIn.get(s) ?? []), v]);
  });

  let walls = 0;
  for (const s of plan) {
    // the strap isn't on every time
    const strap = s.last || roll.chance(0.8) ? roll.between(80, 93) : null;
    const mine = [...(s.last && knownVisit ? [knownVisit] : []), ...(liftIn.get(s) ?? [])];
    // the hard ones have their time in a longer sitting, not in every one
    if (s.to - s.from > 28 * MINUTE && !s.last) {
      if (walls < wallVisits.length && (walls === 0 || roll.chance(0.6))) mine.push(wallVisits[walls++]);
      else if (roll.chance(0.6)) mine.push(...[cliffVisit()].filter((v) => v !== null));
    }
    const until = s.last && lastVisit ? s.to - lasts(lastVisit) - 30 * SECOND : s.to;
    let at = s.from;
    for (let n = 1; at < until; n++) {
      const x = (at - s.from) / (until - s.from);
      const v = x > 0.35 && mine.length && roll.chance(0.6) ? mine.shift()! : next(x);
      if (!v || at + lasts(v) > until + (s.last ? 0 : 3 * MINUTE)) break;
      at = visit(v, at, strap) + (n % 7 ? roll.between(12, 45) * SECOND : roll.between(1.5, 4) * MINUTE);
    }
    if (s.last && lastVisit) visit(lastVisit, Math.max(at, until), strap);
  }

  out.plays.sort((a, b) => b.date - a.date);
  out.live.reverse();
  out.tries.reverse();
  out.goals = goalsOf(m, out, wall);
  return out;
}

/** osu!mania: passes that raise a skillset, two each for the three of them the library has most for. */
function liftsOf(m: Material, shelf: Shelf, roll: Dice): Visit[] {
  const { snap, history, level, msd } = m;
  if (level.mode !== MANIA || !Object.keys(msd).length) return [];
  const at = new Map(snap.maps.map((x, i) => [x.id, i]));
  const sheet = skills(bestPerChart(history.plays, (id) => (id === undefined ? undefined : at.get(id)), snap.maps, level.keys), level.keys);
  const acc = 0.966;
  const found = sheet.skills
    .map((s, k) => {
      const now = s.value ?? 0;
      // worth a bit more than the skill itself, but not so much that it looks overrated
      const fits = (x: MapRow): boolean => {
        const row = msd[x.id]?.[3];
        if (!row) return false;
        const v = row[k + 1] * worthOf(acc);
        return v >= now * 1.0 && v <= now * 1.07 && x.sr < level.top + 0.9;
      };
      return { fits, n: now ? snap.maps.filter(fits).length : 0 };
    })
    .filter((s) => s.n >= 6)
    .sort((a, b) => b.n - a.n)
    .slice(0, 3);
  return roll
    .shuffle(found.flatMap((s) => [s, s, s]))
    .flatMap((s) => {
      const map = shelf.take(level.top, s.fits);
      return map ? [{ map, ends: roll.chance(0.4) ? (["retry", "pass"] as Outcome[]) : (["pass"] as Outcome[]), acc: acc + roll.near(0, 0.003) }] : [];
    });
}

/** Goals this fits: a skill that grew this week, the map that fell, one reached on the way, and pp. */
function goalsOf(m: Material, made: Made, wall: MapRow | undefined): Goal[] {
  const { snap, history, level, now } = m;
  const monday = weekStart(now);
  const created = now - 24 * DAY;
  const out: Goal[] = [];
  const title = (x: MapRow): string => snap.sets[x.set].title;

  if (level.mode === MANIA) {
    const at = new Map(snap.maps.map((x, i) => [x.id, i]));
    const all = [...made.plays, ...history.plays];
    const sheet = (until: number) => skills(bestPerChart(all, (id) => (id === undefined ? undefined : at.get(id)), snap.maps, level.keys, { until }), level.keys);
    const before = sheet(monday);
    const after = sheet(now);
    const grown = after.skills.map((s, k) => ({ skillset: s.skillset as GoalSkill, was: before.skills[k].value ?? 0, is: s.value ?? 0 })).sort((a, b) => b.is - b.was - (a.is - a.was))[0];
    if (grown && grown.is > 0) out.push({ id: "sample-skill", kind: "skill", keys: level.keys, skillset: grown.skillset, target: Math.ceil((grown.is + 0.3) * 2) / 2, start: round2(grown.was - 0.7), created });
  }
  if (wall) {
    const passes = made.plays.filter((p) => p.map === wall.id && !p.failed);
    const reached = Math.max(0, ...passes.map((p) => p.acc));
    out.push({ id: "sample-map", kind: "chart", map: wall.id, beatmapId: wall.onlineId, title: title(wall), version: wall.version, acc: Math.min(1, Math.ceil((reached + 0.004) * 200) / 200), rate: 1, start: Math.min(...passes.map((p) => p.acc)) - 0.012, created: created + 9 * DAY });
  }
  // the best pass of this week (or, when that's just begun, of the last seven days) on a map played before:
  // its goal was just under that, and over the best until then
  const under = (acc: number): number => Math.floor(acc * 200) / 200;
  const done = made.live.filter((p) => p.date > now - 7 * DAY && p.map !== wall?.id && p.rate === null && p.bestBefore !== null && under(p.accuracy) > p.bestBefore).sort((a, b) => Number(b.date > monday) - Number(a.date > monday) || b.accuracy - a.accuracy)[0];
  if (done) {
    const map = snap.maps.find((x) => x.id === done.map)!;
    out.push({ id: "sample-done", kind: "chart", map: map.id, beatmapId: map.onlineId, title: title(map), version: map.version, acc: under(done.accuracy), rate: 1, start: done.bestBefore, created, done: done.date });
  }
  const ruleset = (["osu", "taiko", "fruits", "mania"] as const)[level.mode];
  const pp = history.stats[ruleset]?.pp;
  if (pp) out.push({ id: "sample-pp", kind: "profile", ruleset, metric: "pp", target: Math.ceil((pp + 60) / 100) * 100, start: pp, created });
  return out;
}
