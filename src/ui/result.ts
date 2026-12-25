/* result.ts — the top of a result, shared by a score (views/score.ts) and a try (views/tries.ts): the
 * map's cover across the page, on it a slanted plate with a ring (the accuracy between the grades, or
 * how far a try got) and what was played. Styles: score.css. And the edge below it, like the one of a
 * set's tile: what a play is made of, or the plays of the history, or the library on the disk. */
import { esc, num, rankInfo } from "../lib/format";
import { t } from "../lib/i18n";
import type { LivePlay } from "../lib/types";
import { icon } from "./icons";

const CATCH = 2;
/** where each grade starts (lazer's ScoreProcessor), with its number in rankInfo */
const GRADES: Record<number, readonly (readonly [number, number])[]> = {
  [-1]: [[0, 0], [0.7, 1], [0.8, 2], [0.9, 3], [0.95, 4]],
  [CATCH]: [[0, 0], [0.85, 1], [0.9, 2], [0.94, 3], [0.98, 4]],
};

export interface Ring {
  /** 0 to 1 */
  value: number;
  /** in its middle: the grade, or how far it got */
  label: string;
  color: string;
  /** the grades around it, as this ruleset has them */
  mode?: number;
}

/** a circle's stretch from `a` to `b` (0 to 1, clockwise from the top) */
const arc = (r: number, a: number, b: number, attrs: string): string =>
  `<circle cx="100" cy="100" r="${r}" pathLength="100" stroke-dasharray="${((b - a) * 100).toFixed(2)} 100" stroke-dashoffset="${(-a * 100).toFixed(2)}" ${attrs}/>`;

/** gradients need an id of their own: a page that's hidden can have a ring too */
let rings = 0;

export function ringHtml(o: Ring): string {
  const id = `ring-${++rings}`;
  const v = Math.min(1, Math.max(0, o.value));
  const steps = o.mode === undefined ? [] : (GRADES[o.mode] ?? GRADES[-1]);
  const grades = steps
    .map(([from, rank], i) => {
      const to = steps[i + 1]?.[0] ?? 1;
      return arc(94, from + 0.004, to - 0.004, `stroke="${rankInfo(rank).color}" class="acc-ring-step${v >= from ? " on" : ""}"`);
    })
    .join("");
  return `
    <div class="acc-ring" style="--c:${o.color}">
      <svg viewBox="0 0 200 200" aria-hidden="true">
        ${steps.length ? `<defs><linearGradient id="${id}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#7cf6ff"/><stop offset="1" stop-color="#baffa9"/></linearGradient></defs>` : ""}
        <g transform="rotate(-90 100 100)" fill="none">
          ${grades}
          <circle cx="100" cy="100" r="77" class="acc-ring-track"/>
          ${v > 0 ? arc(77, 0, v, `class="acc-ring-value" style="stroke:${steps.length ? `url(#${id})` : "var(--c)"}"`) : ""}
        </g>
      </svg>
      <b class="acc-ring-label${o.label.length > 2 ? " long" : ""}">${esc(o.label)}</b>
    </div>`;
}

export interface Hero {
  /** the cover's address */
  art: string | null;
  back: boolean;
  kicker: string;
  title: string;
  line: string;
  /** chips and words under it, as HTML */
  meta: string;
  ring: Ring;
  /** the numbers, the first one large: value, what it is, and whether it's good news */
  figures: { v: string; k: string; up?: boolean }[];
}

export function resultHero(o: Hero): string {
  return `
    <header class="res">
      <div class="res-art">${o.art ? `<img class="parallax" src="${o.art}" alt="" decoding="async" />` : ""}</div>
      ${o.back ? `<button class="btn btn-sm res-back" type="button">${icon("arrow-left")}<span>${t("Back")}</span></button>` : ""}
      <div class="res-plate">
        ${ringHtml(o.ring)}
        <div class="res-text">
          <p class="res-kicker">${esc(o.kicker)}</p>
          <h1 class="res-title">${esc(o.title)}</h1>
          <p class="res-line">${esc(o.line)}</p>
          <div class="meta-line res-meta">${o.meta}</div>
          <dl class="res-figures num">${o.figures.map((f) => `<div><dt${f.up ? ' class="up"' : ""}>${esc(f.k)}</dt><dd>${esc(f.v)}</dd></div>`).join("")}</dl>
        </div>
      </div>
    </header>`;
}

export interface Part {
  label: string;
  n: number;
  color: string;
  /** what the number says instead of itself */
  text?: string;
  /** counted, but not a part of the whole (no piece of the edge) */
  apart?: boolean;
}

const NAMES: Record<string, string> = {
  perfect: "Perfect", great: "Great", good: "Good", ok: "Ok", meh: "Meh", miss: "Miss",
  large_tick_hit: "Drops", small_tick_hit: "Droplets", slider_tail_hit: "Slider ends",
};
/** OsuColour.ForHitResult */
const COLOURS: Record<string, string> = {
  perfect: "#99eeff", great: "#66ccff", good: "#b3d944", ok: "#88b300", meh: "#ffcc22", miss: "#ed1121",
  large_tick_hit: "#66ccff", small_tick_hit: "#88b300", slider_tail_hit: "#66ccff",
};
/** the judgements shown, in order, per ruleset */
const SHOWN: Record<number, string[]> = {
  0: ["great", "ok", "meh", "miss"],
  1: ["great", "ok", "miss"],
  2: ["great", "large_tick_hit", "small_tick_hit", "miss"],
  3: ["perfect", "great", "good", "ok", "meh", "miss"],
};
/** what a play is made of, as lazer counted it */
export function playParts(p: Pick<LivePlay, "mode" | "statistics" | "maximumStatistics">): Part[] {
  return (SHOWN[p.mode] ?? SHOWN[3])
    .filter((k) => k === "miss" || (p.maximumStatistics[k] ?? 0) > 0 || (p.statistics[k] ?? 0) > 0)
    .map((k) => ({ label: NAMES[k], n: p.statistics[k] ?? 0, color: COLOURS[k] }));
}

/** The edge under a page's top, a piece per part as wide as it's many, and the parts' numbers under it
 * (components.css). */
export function partsEdge(parts: readonly Part[]): string {
  const all = parts.reduce((a, p) => a + (p.apart ? 0 : p.n), 0);
  const edge = parts
    .filter((p) => !p.apart && p.n > 0)
    .map((p) => `<i style="flex:${(p.n / Math.max(1, all)).toFixed(5)} 0 6px;--c:${p.color}" data-tip="${esc(`${p.label}: ${num(p.n)}`)}"></i>`)
    .join("");
  return `
    <div class="edge">${edge}</div>
    <dl class="parts num">${parts.map((p) => `<div style="--c:${p.color}"${p.n ? "" : ' class="none"'}><dt>${esc(p.label)}</dt><dd>${esc(p.text ?? num(p.n))}</dd></div>`).join("")}</dl>`;
}
