/* replay.ts — the replay of a made-up osu!mania pass: keys pressed so that judging it (lib/replay) comes
 * to about the judgements the pass says it has, with most of what was lost where the chart is densest.
 * The other rulesets have none. */
import { maniaWindows, MISS, RESULTS } from "../replay";
import type { ChartData, LivePlay } from "../types";
import { dice, hash } from "./dice";

/** a hold's end is judged with half as much room again */
const TAIL = 1.5;
const MEH = 4;
/** how far around it (ms) a note's company is counted */
const NEAR = 750;

interface Note {
  at: number;
  col: number;
  length: number;
  /** ms to the notes before and after it in its column (from end to start) */
  before: number;
  after: number;
}

/** The frames ([time, keys, 0, 0] each) for a pass on its chart. */
export function maniaFrames(d: ChartData, od: number, p: Pick<LivePlay, "id" | "mods" | "rate" | "statistics">): number[] {
  const roll = dice(hash(p.id));
  const rate = p.rate ?? 1;
  const windows = maniaWindows(od, p.mods, rate);

  const notes: Note[] = [];
  for (let i = 0; i < d.notes.length; i += 3) notes.push({ at: d.notes[i], col: d.notes[i + 1], length: d.notes[i + 2], before: Infinity, after: Infinity });
  notes.sort((a, b) => a.at - b.at);
  const lastIn = new Map<number, Note>();
  for (const n of notes) {
    const prev = lastIn.get(n.col);
    if (prev) prev.after = n.before = n.at - prev.at - prev.length;
    lastIn.set(n.col, n);
  }

  // every note and every hold's end, the ones in the thick of it first (with some luck)
  let from = 0;
  let to = 0;
  const judged = notes.flatMap((n) => {
    while (notes[from].at < n.at - NEAR) from++;
    while (to < notes.length && notes[to].at <= n.at + NEAR) to++;
    const thick = to - from;
    return n.length > 0 ? [{ n, tail: false, thick }, { n, tail: true, thick }] : [{ n, tail: false, thick }];
  });
  const most = Math.max(1, ...judged.map((j) => j.thick));
  const order = judged.map((j) => ({ j, heat: (j.thick / most) * 0.8 + roll.next() })).sort((a, b) => b.heat - a.heat).map((x) => x.j);

  /** whether a note can be hit that badly without the one next to it in the column getting the press */
  const room = ({ n, tail }: { n: Note; tail: boolean }, result: number): boolean => {
    if (result === MISS) return tail ? n.length > 4 * TAIL * windows[MEH] : n.length === 0 && Math.min(n.before, n.after) > 2 * windows[MEH] + 40;
    const wide = windows[result] * (tail ? TAIL : 1);
    return tail ? n.length > wide + 60 && n.after > wide + windows[0] + 30 : Math.min(n.before, n.after) > 2 * wide + 20;
  };
  const results = new Map<Note, { head: number; tail: number }>(notes.map((n) => [n, { head: 0, tail: 0 }]));
  const taken = new Set<(typeof order)[number]>();
  for (let result = MISS as number; result > 0; result--) {
    let left = p.statistics[RESULTS[result]] ?? 0;
    for (const j of order) {
      if (left <= 0) break;
      if (taken.has(j) || !room(j, result)) continue;
      taken.add(j);
      results.get(j.n)![j.tail ? "tail" : "head"] = result;
      left--;
    }
  }

  /** how far off a press or a letting go is for a result, a little early on the whole */
  const off = (result: number): number =>
    result === 0 ? Math.max(-windows[0], Math.min(windows[0], roll.near(-2, windows[0] * 0.42))) * 0.98 : roll.between(windows[result - 1] + 0.6, windows[result] - 0.6) * (roll.chance(0.57) ? -1 : 1);

  // from the last note back, so each key is up again before its column's next press
  const moves: [at: number, col: number, down: boolean][] = [];
  const pressed = new Map<number, number>();
  for (const n of [...notes].reverse()) {
    const r = results.get(n)!;
    if (r.head === MISS) continue;
    const latest = (pressed.get(n.col) ?? Infinity) - 6;
    const press = Math.min(n.at + off(r.head), latest - 8);
    const up = n.length > 0 ? (r.tail === MISS ? press + n.length * 0.45 : n.at + n.length + off(r.tail) * TAIL) : press + roll.between(36, 70) * rate;
    moves.push([press, n.col, true], [Math.max(press + 5, Math.min(up, latest)), n.col, false]);
    pressed.set(n.col, press);
  }
  moves.sort((a, b) => a[0] - b[0]);
  const frames: number[] = [Math.min(0, moves[0]?.[0] ?? 0) - 1000, 0, 0, 0];
  let keys = 0;
  for (const [at, col, down] of moves) {
    keys = down ? keys | (1 << col) : keys & ~(1 << col);
    frames.push(at, keys, 0, 0);
  }
  return frames;
}
