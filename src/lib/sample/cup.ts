/* cup.ts — a made-up tournament that's over: eight players, a pool per round that gets harder, and every
 * match with its warm-ups, bans, picks and games, the final gone all the way to the tiebreaker. The maps
 * are your library's, the players don't exist. */
import type { Choice, Match, MatchGame, MatchScore, OsuMatch, Side } from "../matches";
import type { Pool, PoolKind, PoolSlot } from "../pools";
import { dayShift } from "../sittings";
import type { History, MapRow, Snapshot } from "../types";
import { dice, type Dice } from "./dice";
import { Shelf, usable, type Level } from "./maps";
import { resultOf } from "./results";
import { say } from "./switch";

const MANIA = 3;
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** osu! rooms and players with numbers it doesn't give out */
const ROOMS = 999_100_000;
const PLAYERS = 999_200_000;

export interface Cup {
  pools: Pool[];
  matches: Match[];
}

interface Player {
  id: number;
  name: string;
  /** what they play better or worse than the rest, −1 to 1 by kind of slot */
  likes: Record<string, number>;
}

interface Round {
  name: string;
  bestOf: number;
  /** each side's */
  bans: number;
  /** stars above your own level */
  up: number;
  mania: [string, number][];
  others: [string, number][];
}

const ROUNDS: Round[] = [
  {
    name: say("Fumen Cup: Quarterfinals", "Fumen Cup: Viertelfinale"),
    bestOf: 9,
    bans: 1,
    up: 0.1,
    mania: [["RC", 4], ["LN", 3], ["HB", 2], ["SV", 1], ["EX", 1], ["TB", 1]],
    others: [["NM", 4], ["HD", 2], ["HR", 2], ["DT", 3], ["FM", 2], ["TB", 1]],
  },
  {
    name: say("Fumen Cup: Semifinals", "Fumen Cup: Halbfinale"),
    bestOf: 11,
    bans: 1,
    up: 0.4,
    mania: [["RC", 5], ["LN", 3], ["HB", 2], ["SV", 2], ["EX", 1], ["TB", 1]],
    others: [["NM", 5], ["HD", 2], ["HR", 2], ["DT", 3], ["FM", 2], ["TB", 1]],
  },
  {
    name: say("Fumen Cup: Finals", "Fumen Cup: Finale"),
    bestOf: 13,
    bans: 2,
    up: 0.7,
    mania: [["RC", 6], ["LN", 4], ["HB", 3], ["SV", 2], ["EX", 1], ["TB", 1]],
    others: [["NM", 6], ["HD", 3], ["HR", 3], ["DT", 4], ["FM", 2], ["TB", 1]],
  },
];

/** the mods a kind is played with (osu!mania's have none) */
const MODS: Record<string, string[]> = { HD: ["HD"], HR: ["HR"], DT: ["DT"] };
/** how far a kind's first and last slot are from the pool's middle, in stars */
const CLIMB: Record<string, [number, number]> = { RC: [-0.5, 0.6], LN: [-0.4, 0.5], HB: [-0.2, 0.4], SV: [-0.4, -0.1], EX: [0.4, 0.4], TB: [0.9, 0.9] };

const NAMES = ["Nachtfalter", "lowtide", "soft reset", "Blaubeere", "Papierboot", "paper crane", "Zweitakt", "Mondkeks"];

/** the matches: round, players (by place in NAMES), maps won, and when (days from the final, hour) */
const BRACKET: [round: number, red: number, blue: number, won: [number, number], day: number, hour: number][] = [
  [0, 0, 7, [5, 1], -8, 17],
  [0, 1, 4, [5, 4], -8, 19.5],
  [0, 2, 5, [5, 2], -7, 17],
  [0, 3, 6, [5, 3], -7, 19.5],
  [1, 0, 1, [4, 6], -1, 17],
  [1, 2, 3, [6, 3], -1, 20],
  [2, 0, 3, [7, 5], 0, 16],
  [2, 1, 2, [7, 6], 0, 19],
];

export interface CupMaterial {
  snap: Snapshot;
  history: History;
  level: Level;
  now: number;
  /** whether a difficulty has the character of a kind of slot (views/pool-picker) */
  suits: (kind: string, m: MapRow) => boolean | null;
}

export function makeCup(m: CupMaterial, seed: number): Cup {
  const { snap, level, now } = m;
  const roll = dice(seed);
  // a match's games are known by osu!'s number of the difficulty
  const shelf = new Shelf(usable(snap, m.history, level, now).filter((x) => !!x.onlineId && x.onlineId > 0), roll);
  /** the last Sunday whose evening is over */
  let sunday = dayShift(now, -(new Date(now).getDay() % 7));
  if (now < sunday + 23 * HOUR) sunday = dayShift(sunday, -7);

  const names = roll.shuffle(NAMES);
  const kindsAll = [...new Set(ROUNDS.flatMap((r) => (level.mode === MANIA ? r.mania : r.others).map(([k]) => k)))];
  const players: Player[] = names.map((name, i) => ({ id: PLAYERS + i, name, likes: Object.fromEntries(kindsAll.map((k) => [k, roll.between(-1, 1)])) }));

  const maps = new Map<string, MapRow>();
  const pools = ROUNDS.map((round, i): Pool => {
    const kinds: PoolKind[] = (level.mode === MANIA ? round.mania : round.others).map(([code, count]) => ({ code, count, mods: MODS[code] ?? [] }));
    const id = `sample-pool-${i + 1}`;
    const slots = kinds.flatMap((k) =>
      Array.from({ length: k.count }, (_, n): PoolSlot[] => {
        const [from, to] = CLIMB[k.code] ?? [-0.4, 0.5];
        const stars = level.sr + round.up + (k.count > 1 ? from + ((to - from) * n) / (k.count - 1) : to);
        const long = k.code === "TB" ? 150_000 : 0;
        const map = shelf.take(stars, (x) => x.length >= long && m.suits(k.code, x) !== false) ?? shelf.take(stars);
        if (!map) return [];
        const slot = k.count === 1 ? k.code : `${k.code}${n + 1}`;
        maps.set(`${id}/${slot}`, map);
        return [{ slot, map: map.id, onlineId: map.onlineId, note: "" }];
      }).flat(),
    );
    const start = dayShift(sunday, -30);
    return { id, name: round.name, mode: level.mode, ...(level.mode === MANIA ? { keys: level.keys } : {}), categories: kinds, note: "", created: start + i * HOUR, updated: start + i * HOUR, slots };
  });
  const noted = pools[2].slots.find((s) => s.slot === "TB");
  if (noted) noted.note = say("The last minute decides it.", "Die letzte Minute entscheidet.");

  const matches = BRACKET.flatMap(([r, red, blue, won, day, hour], i): Match[] => {
    const match = play(ROUNDS[r], pools[r], maps, players[red], players[blue], won, dayShift(sunday, day) + hour * HOUR, i, { snap, level, shelf, roll });
    return match ? [match] : [];
  });
  return { pools, matches };
}

/** One match as its room would have it; null when its pool is too empty for it. */
function play(
  round: Round,
  pool: Pool,
  maps: ReadonlyMap<string, MapRow>,
  red: Player,
  blue: Player,
  won: [number, number],
  at: number,
  n: number,
  { snap, level, shelf, roll }: { snap: Snapshot; level: Level; shelf: Shelf; roll: Dice },
): Match | null {
  const kindOf = (slot: string): string => slot.replace(/\d+$/, "");
  const who: Record<Side, Player> = { red, blue };
  const winner: Side = won[0] > won[1] ? "red" : "blue";
  const loser: Side = winner === "red" ? "blue" : "red";
  const games = won[0] + won[1];
  const tiebreaker = games === round.bestOf;
  let open = pool.slots.map((s) => s.slot).filter((s) => kindOf(s) !== "TB");
  if (open.length < games + 2 * round.bans - (tiebreaker ? 1 : 0) || (tiebreaker && !maps.has(`${pool.id}/TB`))) return null;

  /** the slot of what's open that a side likes most (or least), with some whim */
  const choose = (side: Side, most: boolean): string => {
    const [best] = open.map((s) => [(who[side].likes[kindOf(s)] ?? 0) * (most ? 1 : -1) + roll.near(0, 0.45), s] as const).sort((a, b) => b[0] - a[0]);
    open = open.filter((s) => s !== best[1]);
    return best[1];
  };
  const first: Side = roll.chance(0.5) ? "red" : "blue";
  const second: Side = first === "red" ? "blue" : "red";
  const bans: Choice[] = Array.from({ length: round.bans }, () => [second, first] as const).flatMap((both) => both.map((side) => ({ side, slot: choose(side, false) })));

  // who takes which game: the winner has the last one, the rest comes as it may
  const takes: Side[] = [...roll.shuffle<Side>([...Array(Math.max(...won) - 1).fill(winner), ...Array(Math.min(...won)).fill(loser)]), winner];

  const played: MatchGame[] = [];
  let clock = at + roll.between(3, 6) * MINUTE;
  const game = (map: MapRow, kind: string, takenBy: Side): void => {
    const set = snap.sets[map.set];
    const mods = MODS[kind] ?? [];
    const rate = mods.includes("DT") ? 1.5 : 1;
    const start = Math.round(clock);
    const end = Math.round(start + map.length / rate + roll.between(8, 16) * 1000);
    const middle = 0.972 - (map.sr - level.sr - round.up) * 0.018 + roll.near(0, 0.004);
    const apart = Math.abs(roll.near(0.006, 0.006)) + 0.001;
    const score = (side: Side, better: boolean): MatchScore => {
      const about = middle + (better ? apart : -apart) + (who[side].likes[kind] ?? 0) * 0.004;
      const r = resultOf(map, Math.min(0.9985, Math.max(0.82, about)), roll);
      return { user: who[side].id, score: r.score, acc: r.acc, combo: r.combo, misses: r.hits.miss ?? 0, team: "none", passed: true, mods: [] };
    };
    let up = score(takenBy, true);
    let down = score(takenBy === "red" ? "blue" : "red", false);
    // a long combo can turn it around: the numbers go to whom they belong
    if (down.score >= up.score) [up, down] = [{ ...down, user: up.user, score: down.score + 1 }, { ...up, user: down.user }];
    const scores = takenBy === "red" ? [up, down] : [down, up];
    played.push({ id: ROOMS + n * 100 + played.length, beatmapId: map.onlineId!, setId: set.onlineId, title: `${set.artist} - ${set.title} [${map.version}]`, start, end, mode: map.mode, mods, scoring: "scorev2", teamType: "head-to-head", scores });
    clock = end + roll.between(70, 140) * 1000;
  };

  // a warm-up each, on something easy that's in no pool
  const warm = Array.from({ length: 2 }, () => shelf.take(level.sr - 0.6)).filter((x) => x !== undefined);
  warm.forEach((map, i) => game(map, "", i ? "red" : "blue"));
  takes.forEach((side, i) => {
    const picks = i % 2 ? second : first;
    const slot = tiebreaker && i === games - 1 ? "TB" : choose(picks, true);
    game(maps.get(`${pool.id}/${slot}`)!, kindOf(slot), side);
  });

  const end = Math.round(clock);
  const room: OsuMatch = { id: ROOMS + n, name: `FC: (${red.name}) vs (${blue.name})`, start: at - 5 * MINUTE, end, users: [red, blue].map(({ id, name }) => ({ id, name })), games: played };
  const final = round === ROUNDS[2] && tiebreaker;
  return {
    id: `sample-match-${n + 1}`,
    poolId: pool.id,
    red: red.name,
    blue: blue.name,
    at,
    bestOf: round.bestOf,
    mpId: room.id,
    warmups: warm.length,
    firstPick: first,
    bans,
    picks: [],
    result: room,
    fetched: end,
    note: final ? say("The first final that went to the tiebreaker.", "Das erste Finale, das in den Tiebreaker ging.") : "",
    created: at - 6 * DAY,
    updated: end,
  };
}
