/* set-tile.ts — a beatmap set as a tile, the same everywhere sets stand next to each other (the
 * library, home). The tile is slanted and its words stand upright: the cover fills it and runs out into
 * the page's colour where the title is, the difficulties are the bottom edge, each a piece in its star
 * colour, and the corners say rulesets and keys, the hardest difficulty's stars and your best grade.
 * With the cursor on it the mapper, length and tempo come up under the artist. Styles: tiles.css.
 */
import { thumbUrl } from "../lib/api";
import { bpm, displayArtist, displayTitle, duration, esc, pct, rankInfo, srChip, srColor, srInk, stars } from "../lib/format";
import { t } from "../lib/i18n";
import { isBest, playMods, rankNumber } from "../lib/live";
import { store } from "../lib/store";
import type { LivePlay, MapRow, SetRow } from "../lib/types";
import { icon, type IconName } from "./icons";
import { playParts } from "./result";

/** pieces of the bottom edge, one per difficulty up to this many */
const SPREAD_MAX = 26;

export interface TileOptions {
  /** the difficulties it stands for (a filtered library); all of them without */
  maps?: readonly number[];
  small?: boolean;
  /** a tab in the corner: here begins another part of the library */
  mark?: { label: string; color?: string; ink?: string };
  /** a line that's always there, in place of the one that comes up under the cursor */
  note?: string;
  draggable?: boolean;
}

export function setTile(si: number, o: TileOptions = {}): string {
  const snap = store.snap!;
  const set = snap.sets[si];
  const unicode = store.prefs.unicode;
  const matched = o.maps ?? set.maps;
  const maps = matched.map((mi) => snap.maps[mi]).sort((a, b) => a.sr - b.sr);
  const title = displayTitle(set, unicode);
  const best = maps.reduce<MapRow["best"]>((a, m) => (m.best && (!a || gradeOrder(m.best) > gradeOrder(a)) ? m.best : a), undefined);
  const g = best ? rankInfo(best.rank) : null;
  const more = o.note
    ? `<span>${esc(o.note)}</span>`
    : `<span>${esc(set.creator)}</span><span class="num">${duration(Math.max(0, ...maps.map((m) => m.length)))}</span><span class="num">${bpm(Math.max(0, ...maps.map((m) => m.bpm)))} BPM</span>`;
  return `
    <div class="card${o.small ? " small" : ""}${o.note ? " noted" : ""}" data-set="${si}"${matched.length ? ` data-map="${matched[0]}"` : ""}${o.draggable ? ` draggable="true"` : ""} tabindex="0" role="button" aria-label="${esc(title)}">
      <div class="tl">
        ${set.bg ? `<img class="tl-art" src="${thumbUrl(set.bg, 360)}" alt="" loading="lazy" decoding="async" />` : ""}
        <div class="tl-corner">${o.mark ? `<span class="tl-mark num"${o.mark.color ? ` style="--bb:${o.mark.color};color:${o.mark.ink}"` : ""}><b>${esc(o.mark.label)}</b></span>` : ""}<span class="tl-modes">${modesHtml(maps)}</span></div>
        ${maps.length && !o.small ? `<div class="tl-sr">${srChip(maps[maps.length - 1].sr)}</div>` : ""}
        <div class="tl-text"><b>${esc(title)}</b><span>${esc(displayArtist(set, unicode))}</span>${o.small ? "" : `<div class="tl-more">${more}</div>`}</div>
        ${g ? `<b class="tl-grade" style="--c:${g.color}">${g.label}</b>` : ""}
        <button class="card-play" type="button" tabindex="-1" aria-label="${t("Play")}">${icon("play", "ic-play")}${icon("pause", "ic-pause")}</button>
        <div class="tl-spread">${spreadHtml(maps)}</div>
      </div>
    </div>`;
}

/** A play as a tile of the same shape, its bottom edge what the play is made of. A click opens its score. */
export function playTile(p: LivePlay): string {
  const bg = p.set ? store.snap?.sets.find((s) => s.id === p.set)?.bg : undefined;
  const g = rankInfo(rankNumber(p.rank));
  const title = p.title ?? t("A difficulty that isn't in the library");
  const parts = playParts(p).filter((x) => x.n > 0);
  return `
    <div class="card noted" data-score="${esc(p.id)}" tabindex="0" role="button" aria-label="${esc(title)}">
      <div class="tl">
        ${bg ? `<img class="tl-art" src="${thumbUrl(bg, 360)}" alt="" loading="lazy" decoding="async" />` : ""}
        <div class="tl-corner">${isBest(p) && p.bestBefore !== null ? `<span class="tl-mark"><b>${t("New best")}</b></span>` : ""}<span class="tl-modes">${p.mode >= 0 && p.mode <= 3 ? icon(`mode-${p.mode}` as IconName) : ""}</span></div>
        ${p.stars !== null ? `<div class="tl-sr">${srChip(p.stars)}</div>` : ""}
        <div class="tl-text"><b>${esc(title)}</b><span>${esc([p.version ? `[${p.version}]` : "", playMods(p)].filter(Boolean).join(" "))}</span><div class="tl-more tl-acc num"><b>${pct(p.accuracy)}</b></div></div>
        <b class="tl-grade" style="--c:${g.color}">${g.label}</b>
        <div class="tl-spread">${parts.map((x) => `<i style="flex:${x.n} 0 3px;--c:${x.color}"></i>`).join("")}</div>
      </div>
    </div>`;
}

/** The edge at the bottom of a page's top (hero.css): a set's difficulties, a click opens one (data-to:
 * its index). `on`: the one the page is about. */
export function spreadNav(set: SetRow, on?: number): string {
  const { maps } = store.snap!;
  return `<nav class="hero-spread" aria-label="${t("Difficulties")}">${[...set.maps]
    .sort((a, b) => maps[a].mode - maps[b].mode || maps[a].sr - maps[b].sr)
    .map((mi) => {
      const m = maps[mi];
      const cls = [m.sr >= 7.7 ? "deep" : "", mi === on ? "on" : ""].filter(Boolean).join(" ");
      return `<button type="button" data-to="${mi}" style="--c:${srColor(m.sr)};--on:${srInk(m.sr)}" data-tip="${esc(`${m.version}\n${stars(m.sr)}★\n${t("Click to open")}`)}"${cls ? ` class="${cls}"` : ""} aria-label="${esc(m.version)}">${icon("arrow-right")}</button>`;
    })
    .join("")}</nav>`;
}

/** the difficulties by star rating; of very big sets every so many */
function spreadHtml(maps: readonly MapRow[]): string {
  const shown = maps.length <= SPREAD_MAX ? maps : Array.from({ length: SPREAD_MAX }, (_, i) => maps[Math.round((i / (SPREAD_MAX - 1)) * (maps.length - 1))]);
  return shown.map((m) => `<i${m.sr >= 7.7 ? ` class="deep"` : ""} style="--c:${srColor(m.sr)}"></i>`).join("");
}

/** the rulesets as their icons, mania with its key counts */
function modesHtml(maps: readonly MapRow[]): string {
  const modes = [...new Set(maps.map((m) => m.mode))].sort((a, b) => a - b);
  const keys = [...new Set(maps.filter((m) => m.mode === 3).map((m) => Math.round(m.cs)))].sort((a, b) => a - b);
  return modes
    .map((m) => {
      if (m < 0 || m > 3) return "";
      if (m !== 3) return icon(`mode-${m}` as IconName);
      return `<b class="num">${keys.length > 2 ? `${keys[0]}–${keys[keys.length - 1]}K` : keys.map((k) => `${k}K`).join(" ")}</b>`;
    })
    .join("");
}

/** Orders best scores: grade first (silver ranks with gold), then accuracy. */
export function gradeOrder(b: NonNullable<MapRow["best"]>): number {
  const g = b.rank === 5 ? 4 : b.rank === 7 ? 6 : b.rank;
  return g * 1000 + b.acc;
}
