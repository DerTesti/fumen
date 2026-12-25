/* results.ts — a made-up result that adds up: judgements that come to about the accuracy wanted, and the
 * accuracy, combo, score and grade they come to in turn, the way lazer reckons them. */
import type { MapRow } from "../types";
import type { Dice } from "./dice";

const MANIA = 3;
const CATCH = 2;

/** what each judgement is worth of the best one, per ruleset */
const WORTH: Record<number, Record<string, number>> = {
  0: { great: 1, ok: 1 / 3, meh: 1 / 6, miss: 0 },
  1: { great: 1, ok: 0.5, miss: 0 },
  2: { great: 1, miss: 0 },
  3: { perfect: 1, great: 300 / 305, good: 200 / 305, ok: 100 / 305, meh: 50 / 305, miss: 0 },
};
/** of the accuracy that's lost, how much goes to which judgement (osu!mania: after its Greats) */
const LOST: Record<number, Record<string, number>> = {
  0: { ok: 0.68, meh: 0.07, miss: 0.25 },
  1: { ok: 0.72, miss: 0.28 },
  2: { miss: 1 },
  3: { good: 0.62, ok: 0.17, meh: 0.05, miss: 0.16 },
};

export interface Result {
  hits: Record<string, number>;
  acc: number;
  combo: number;
  score: number;
  /** lazer's ScoreRank (7: SS with Hidden … 0: D) */
  rank: number;
  /** judgements in all */
  total: number;
}

/** How many judgements a difficulty has (osu!mania: a hold's start and end). */
export const judgements = (m: Pick<MapRow, "mode" | "objects" | "holds">): number => m.objects + (m.mode === MANIA ? m.holds : 0);

/** lazer's names for the grades, by number */
export const RANK_NAMES = ["D", "C", "B", "A", "S", "SH", "X", "XH"] as const;

function rankOf(mode: number, acc: number, misses: number): number {
  if (acc >= 1) return 6;
  const steps = mode === CATCH ? [0.98, 0.94, 0.9, 0.85] : [0.95, 0.9, 0.8, 0.7];
  const at = steps.findIndex((s) => acc >= s);
  const rank = at < 0 ? 0 : 4 - at;
  // osu! and taiko give no S with a miss
  return rank === 4 && misses > 0 && mode < CATCH ? 3 : rank;
}

/** A result on a difficulty with about this accuracy (0–1). */
export function resultOf(m: Pick<MapRow, "mode" | "objects" | "holds">, about: number, roll: Dice): Result {
  const mode = WORTH[m.mode] ? m.mode : 0;
  const worth = WORTH[mode];
  const total = Math.max(1, judgements(m));
  const hits: Record<string, number> = {};
  let lost = Math.max(0, 1 - about) * total;
  let rest = total;
  const put = (name: string, n: number): void => {
    n = Math.max(0, Math.min(rest, Math.round(n)));
    rest -= n;
    if (n) hits[name] = n;
  };
  if (mode === MANIA) {
    // even a very good play has its Greats, and they cost next to nothing
    const greats = total * Math.min(0.36, 0.19 + 4 * (1 - about)) * roll.between(0.9, 1.1);
    put("great", Math.min(greats, lost / (1 - worth.great)));
    lost -= (hits.great ?? 0) * (1 - worth.great);
  }
  for (const [name, share] of Object.entries(LOST[mode])) put(name, (lost * share * roll.between(0.75, 1.25)) / (1 - worth[name]));
  const best = mode === MANIA ? "perfect" : "great";
  hits[best] = (hits[best] ?? 0) + rest;

  const acc = Object.entries(hits).reduce((a, [name, n]) => a + worth[name] * n, 0) / total;
  const misses = hits.miss ?? 0;
  // the misses cut the song into pieces, the longest of them a good deal longer than the average
  const combo = misses ? Math.min(total - misses, Math.round((total / (misses + 1)) * roll.between(1.3, 1.9))) : total;
  const score =
    mode === MANIA ? 150_000 * (combo / total) + 850_000 * acc ** (2 + 2 * acc) : 500_000 * (combo / total) * acc + 500_000 * acc ** 5;
  return { hits, acc, combo, score: Math.round(score), rank: rankOf(mode, acc, misses), total };
}
