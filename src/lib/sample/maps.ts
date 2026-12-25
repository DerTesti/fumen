/* maps.ts — what the made-up plays and the tournament are on: how you play, read off your real passes,
 * and difficulties out of your library to go with it. */
import type { History, MapRow, Snapshot } from "../types";
import type { Dice } from "./dice";

const MANIA = 3;
/** your latest passes say how you play */
const LATEST = 300;
/** …when there are at least this many */
const ENOUGH = 10;
const DAY = 86_400_000;
/** difficulties you really played this recently stay out: they'd be in every list twice */
const RECENT = 60 * DAY;

export interface Level {
  mode: number;
  /** osu!mania: the key count */
  keys: number;
  /** the star rating in the middle of your passes, and up where it gets hard */
  sr: number;
  top: number;
  /** the accuracy in the middle, 0–1 */
  acc: number;
}

/** What there's most of. */
function most(list: readonly number[]): number | undefined {
  const n = new Map<number, number>();
  for (const v of list) n.set(v, (n.get(v) ?? 0) + 1);
  return [...n].sort((a, b) => b[1] - a[1])[0]?.[0];
}

const quantile = (list: readonly number[], q: number): number => [...list].sort((a, b) => a - b)[Math.floor((list.length - 1) * q)];

/** How you play: the ruleset (`mode`, else the one of most of your latest passes), its key count, how
 * hard and how well. */
export function levelOf(snap: Snapshot, history: History, mode: number): Level {
  const byId = new Map(snap.maps.map((m) => [m.id, m]));
  const passes = history.plays.flatMap((p) => {
    const map = p.map && !p.failed ? byId.get(p.map) : undefined;
    return map && map.mode === p.mode && map.mode >= 0 ? [{ p, map }] : [];
  });
  const ruleset = mode >= 0 ? mode : (most(passes.slice(0, LATEST).map((x) => x.map.mode)) ?? most(snap.maps.map((m) => m.mode)) ?? MANIA);
  const own = passes.filter((x) => x.map.mode === ruleset);
  const keys = ruleset === MANIA ? (most(own.slice(0, LATEST).map((x) => Math.round(x.map.cs))) ?? 4) : 0;
  const like = own.filter((x) => x.map.sr > 0 && (ruleset !== MANIA || Math.round(x.map.cs) === keys)).slice(0, LATEST);
  if (like.length < ENOUGH) return { mode: ruleset, keys, sr: 3.4, top: 4.4, acc: 0.965 };
  const srs = like.map((x) => x.map.sr);
  return { mode: ruleset, keys, sr: quantile(srs, 0.5), top: quantile(srs, 0.9), acc: quantile(like.map((x) => x.p.acc), 0.5) };
}

/** The library's difficulties for a level that make a good row: with a cover, neither a snippet nor a
 * marathon, no vibro, and not played for real lately. */
export function usable(snap: Snapshot, history: History, level: Level, now: number): MapRow[] {
  const lately = new Set(history.plays.filter((p) => p.map && p.date > now - RECENT).map((p) => p.map));
  return snap.maps.filter(
    (m) =>
      m.mode === level.mode &&
      (level.mode !== MANIA || Math.round(m.cs) === level.keys) &&
      m.sr > 0 &&
      m.objects >= 80 &&
      m.length >= 45_000 &&
      m.length <= 260_000 &&
      !m.vibro &&
      !m.hidden &&
      !!(m.bg ?? snap.sets[m.set].bg) &&
      !lately.has(m.id),
  );
}

/** how many are looked at for one, and how far (stars) from the closest */
const CLOSE = 10;
const APART = 0.12;

/** Difficulties to take from, each one once, and only one out of a set. */
export class Shelf {
  /** easiest first */
  private readonly maps: MapRow[];
  private readonly sets = new Set<number>();

  constructor(
    maps: readonly MapRow[],
    private readonly roll: Dice,
  ) {
    this.maps = [...maps].sort((a, b) => a.sr - b.sr);
  }

  /** One about as hard as `sr` that `fits` (one of the closest few, or it would be the same maps
   * everywhere); undefined when there's none left. */
  take(sr: number, fits: (m: MapRow) => boolean = () => true): MapRow | undefined {
    const { maps, sets } = this;
    let up = maps.findIndex((m) => m.sr >= sr);
    if (up < 0) up = maps.length;
    let down = up - 1;
    const near: MapRow[] = [];
    const off = (m: MapRow): number => Math.abs(m.sr - sr);
    while (near.length < CLOSE && (down >= 0 || up < maps.length)) {
      const m = up >= maps.length || (down >= 0 && off(maps[down]) < off(maps[up])) ? maps[down--] : maps[up++];
      if (sets.has(m.set) || !fits(m)) continue;
      if (near.length && off(m) > off(near[0]) + APART) break;
      near.push(m);
    }
    if (!near.length) return undefined;
    const map = this.roll.pick(near);
    sets.add(map.set);
    return map;
  }
}
