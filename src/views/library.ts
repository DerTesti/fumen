/* library.ts — the library browser: search, filters, sort, and the sets as tiles or as a list.
 *
 * One component, two uses: the main Library (persistent, keeps scroll position while you visit a
 * set) and collection pages (restricted to the collection's difficulties).
 *
 * Tiles (ui/set-tile.ts, two sizes) open the set page. In the list a click opens a set's matching difficulties right under it, and a difficulty
 * opens the set page on that difficulty. Next to the sort sits the part of the library on screen (a
 * month, a letter, a star rating, whatever the sort goes by): it opens the board of all parts, to jump.
 */
import { thumbUrl } from "../lib/api";
import { shortDan } from "../lib/dan";
import {
  bpm, date, displayArtist, displayTitle, duration, esc, fixed, holdRatio, keysOrMode, mapPatternText, modeLabel, num, pct, rankInfo, relativeTime, spans, srChip, srColor, srInk, stars,
} from "../lib/format";
import {
  DEFAULT_FILTER, filterLibrary, parseQuery, sortSets, type FilterResult, type FilterState, type SetResult, type SetSort,
} from "../lib/search";
import { events, setPrefs, store } from "../lib/store";
import type { LibraryLayout, MapRow } from "../lib/types";
import { player } from "../player";
import { attachSegIndicator, closeMenus, createSelect, openMenu, reduceMotion, uiPrompt, type MenuEntry } from "../ui/controls";
import { icon, type IconName } from "../ui/icons";
import { arrive } from "../ui/motion";
import { gradeOrder, setTile } from "../ui/set-tile";
import { starSlider } from "../ui/star-range";
import { VirtualList } from "../ui/virtual";
import { createSmartCollection, DRAG_TYPE, updateSmartCollection } from "../lib/collections";
import { collectionPicker, openSet, setMenu } from "./actions";
import { openDeleteWindow } from "./delete-window";
import { locale, t, tn } from "../lib/i18n";

const SET_SORTS: { value: SetSort; label: string }[] = [
  { value: "added", label: t("Date added") },
  { value: "title", label: t("Title") },
  { value: "artist", label: t("Artist") },
  { value: "creator", label: t("Mapper") },
  { value: "sr", label: t("Star rating") },
  { value: "bpm", label: "BPM" },
  { value: "length", label: t("Length") },
  { value: "ranked", label: t("Ranked date") },
  { value: "played", label: t("Last played") },
  { value: "peak", label: t("Peak density") },
  { value: "msd", label: "MSD" },
];

/** Sorts where "descending" is the natural first click. */
const DESC_FIRST = new Set<string>(["added", "sr", "bpm", "length", "ranked", "played", "od", "hp", "objects", "ln", "nps", "grade", "peak", "msd"]);

/** The list's date column follows the sort: when sorting by a date, it shows that date. */
const DATE_COLUMN: Partial<Record<SetSort, string>> = { added: t("Added"), played: t("Played"), ranked: t("Ranked") };

interface Column {
  key: SetSort | "date" | null;
  label: string;
  cls: string;
  tip?: string;
}
const LIST_COLUMNS: Column[] = [
  { key: null, label: "", cls: "l-chev" },
  { key: null, label: "", cls: "l-art" },
  { key: "title", label: t("Title"), cls: "l-title" },
  { key: "creator", label: t("Mapper"), cls: "l-creator hide-1" },
  { key: null, label: t("Difficulties"), cls: "l-diffs" },
  { key: "sr", label: t("Stars"), cls: "l-sr" },
  { key: "bpm", label: "BPM", cls: "l-num" },
  { key: "length", label: t("Length"), cls: "l-num" },
  { key: "date", label: t("Added"), cls: "l-date hide-2" },
  { key: null, label: t("Best"), cls: "l-best" },
  { key: null, label: "", cls: "l-open" },
];

/** List row heights: set row, difficulty row, and the gap after an open set's last difficulty. */
const SET_H = 54;
const MAP_H = 38;
const GROUP_GAP = 8;

/** Tiles: the least they're wide, how high they are (tiles.css), and the room between them. */
const TILES = {
  grid: { min: 218, height: 158, gap: 12 },
  small: { min: 146, height: 104, gap: 9 },
} as const;

/** A row of the list: a set, or one of its difficulties while the set is open. */
type Line = { kind: "set"; r: SetResult } | { kind: "map"; set: number; map: number; last: boolean; n: number };

const MODES = [
  { mode: -1, label: t("All") },
  { mode: 0, label: "osu!" },
  { mode: 1, label: "taiko" },
  { mode: 2, label: "catch" },
  { mode: 3, label: "mania" },
];
const KEY_COUNTS = [4, 5, 6, 7, 8, 9, 10];

const STATUS_FILTERS = [
  { label: t("Ranked"), values: [1] },
  { label: t("Approved"), values: [2] },
  { label: t("Qualified"), values: [3] },
  { label: t("Loved"), values: [4] },
  { label: t("Pending / WIP"), values: [0, -1] },
  { label: t("Graveyard"), values: [-2] },
  { label: t("Local"), values: [-3, -4] },
];

/** A part of the library in the current order: a month, a letter, a star rating … */
interface Section {
  label: string;
  /** what the board heads it with (months: their year), and its name under that */
  group?: string;
  short?: string;
  color?: string;
  ink?: string;
  /** where it starts in the sets shown, and how many it has */
  at: number;
  n: number;
}

export interface LibraryOptions {
  title: string | (() => string);
  /** a "more" button next to the title (collection pages) */
  menu?: (at: Element) => void;
  /** Fumen collection pages: rows can be taken out of it */
  collection?: string;
  /** collection page: only these difficulties */
  restrict?: () => Set<number> | undefined;
  subtitle?: () => string;
  /** collection pages don't write the global layout/sort prefs */
  persistent?: boolean;
  emptyHint?: string;
  /** the view changed its query itself (reset, "more by this mapper") */
  onQuery?: (q: string) => void;
  /** searches can be saved as smart collections (the main library); then where to go with a new one */
  onSmartSaved?: (id: string) => void;
}

export class LibraryView {
  readonly el: HTMLElement;
  private filter: FilterState;
  private result: FilterResult = { sets: [], mapCount: 0 };
  private lines: Line[] = [];
  /** sets opened in the list (set indices) */
  private open = new Set<number>();
  /** the set being opened right now: its difficulty rows animate in */
  private opening = -1;
  private scroller: HTMLElement;
  /** the parts of the library in this order, and the sets that start one */
  private sections: Section[] = [];
  private starts = new Map<number, Section>();
  /** the part on screen */
  private here: Section | null = null;
  /** where the last jump ended: its part counts until the page moves on, even if the row it starts in
   * begins with the one before */
  private landed: { top: number; at: Section } | null = null;
  private layout: LibraryLayout = store.prefs.layout;
  private setSort = store.prefs.sort as SetSort;
  private setDesc = store.prefs.sortDesc;
  private cols = 4;
  private cardW = 240;
  private list: VirtualList;
  private body: HTMLElement;
  private offs: (() => void)[] = [];
  /** the smart collection whose search is being changed here */
  private editing: { id: string; name: string } | null = null;

  constructor(private o: LibraryOptions) {
    this.filter = {
      ...DEFAULT_FILTER,
      mode: o.persistent ? store.prefs.mode : -1,
      keys: o.persistent ? [...store.prefs.keys] : [],
    };
    if (!o.persistent) this.setSort = "added";

    const el = document.createElement("section");
    el.className = "view lib-view";
    el.innerHTML = `
      <div class="lib-main">
        <header class="lib-head">
          <button class="icon-btn lib-dock" type="button" data-tip="${t("Collections")}" aria-label="${t("Collections")}">${icon("collection")}</button>
          <div class="lib-title-row"><h1 class="view-title"></h1><span class="lib-count num"></span></div>
          <div class="lib-head-tools">
            <span class="lib-sort-host"></span>
            <button class="icon-btn lib-sort-dir" type="button" aria-label="${t("Sort direction")}"></button>
            <button class="cs lib-jump" type="button" data-tip="${t("Jump to")}" aria-haspopup="true" hidden><span class="cs-label num"></span>${icon("chevron-down", "cs-chev")}</button>
            <div class="seg-pill lib-layout" role="tablist" aria-label="${t("Layout")}">
              <button type="button" data-layout="small" data-tip="${t("Small covers")}" aria-label="${t("Small covers")}">${icon("grid-small")}</button>
              <button type="button" data-layout="grid" data-tip="${t("Covers")}" aria-label="${t("Covers")}">${icon("grid")}</button>
              <button type="button" data-layout="list" data-tip="${t("List")}" aria-label="${t("List")}">${icon("rows")}</button>
            </div>
            <button class="icon-btn lib-shown" type="button" aria-label="${t("The sets shown here")}" data-tip="${t("The sets shown here")}">${icon("more-vert")}</button>
          </div>
        </header>
        <div class="lib-toolbar">
          <div class="seg-pill lib-modes" role="tablist" aria-label="${t("Ruleset")}">
            ${MODES.map((m) => `<button type="button" data-mode="${m.mode}"${m.mode >= 0 ? ` data-tip="${m.label}" aria-label="${m.label}"` : ""}>${m.mode < 0 ? m.label : icon(`mode-${m.mode}` as IconName)}</button>`).join("")}
          </div>
          <div class="lib-keys" role="group" aria-label="${t("Keys")}">
            ${KEY_COUNTS.map((k) => `<button type="button" data-keys="${k}">${k}K</button>`).join("")}
          </div>
          <span class="lib-stars-host"></span>
          <button class="btn btn-ghost lib-filters-btn" type="button">${icon("sliders")}<span>${t("Filters")}</span></button>
        </div>
        <div class="lib-active" hidden></div>
        <div class="lib-list-head" hidden></div>
        <div class="lib-stage">
          <div class="lib-scroll">
            <div class="lib-body"></div>
            <div class="empty-state lib-empty" hidden></div>
          </div>
        </div>
      </div>`;
    this.el = el;
    this.renderTitle();
    if (o.menu) {
      const more = document.createElement("button");
      more.className = "icon-btn lib-more";
      more.type = "button";
      more.dataset.tip = t("Collection");
      more.setAttribute("aria-label", t("Collection actions"));
      more.innerHTML = icon("more");
      more.addEventListener("click", () => o.menu!(more));
      el.querySelector(".lib-title-row")!.appendChild(more);
    }

    this.body = el.querySelector(".lib-body")!;
    this.scroller = el.querySelector(".lib-scroll")!;
    // the star range, always in reach
    const stars = starSlider((min, max) => {
      this.filter.srMin = min;
      this.filter.srMax = max;
      this.run(true);
    });
    el.querySelector(".lib-stars-host")!.replaceWith(stars.el);
    this.syncStars = () => stars.set(this.filter.srMin, this.filter.srMax);

    // sort select
    const sortSel = createSelect(SET_SORTS, this.setSort, (v) => this.setSortKey(v), { prefix: t("Sort"), tip: t("Sort sets by") });
    sortSel.el.classList.add("lib-sort");
    el.querySelector(".lib-sort-host")!.replaceWith(sortSel.el);
    this.syncSortUi = () => {
      sortSel.value = this.setSort;
      const dirBtn = el.querySelector<HTMLButtonElement>(".lib-sort-dir")!;
      dirBtn.innerHTML = icon(this.setDesc ? "arrow-down" : "arrow-up");
      dirBtn.dataset.tip = this.setDesc ? t("Descending") : t("Ascending");
    };

    this.list = new VirtualList({
      scroller: this.scroller,
      body: this.body,
      count: () => this.rowCount(),
      heightOf: (i) => this.rowHeight(i),
      keyOf: (i) => this.rowKey(i),
      renderRow: (i, row) => this.renderRow(i, row),
      rowClass: "vrow",
      overscanPx: 700,
    });

    this.bind();
    attachSegIndicator(el.querySelector(".lib-modes")!);
    attachSegIndicator(el.querySelector(".lib-layout")!);
    this.syncControls();
    this.offs.push(
      events.on("library", () => this.run()),
      events.on("prefs", (p) => {
        if ("unicode" in p) this.list.refresh();
        if ("sidebarCollapsed" in p) this.syncControls();
      }),
      player.bus.on("track", () => this.syncPlaying()),
      player.bus.on("state", () => this.syncPlaying()),
    );
    new ResizeObserver(() => this.measure()).observe(this.scroller);
    this.scroller.addEventListener("scroll", () => this.syncHere(), { passive: true });
    el.querySelector(".lib-jump")!.addEventListener("click", (e) => this.openBoard(e.currentTarget as HTMLElement));
    this.run();
  }

  private syncSortUi: () => void;
  private syncStars: () => void;

  // ── data ──────────────────────────────────────────────────────────────

  /** Re-filters and re-renders. Keeps the scroll position unless `resetScroll`. */
  run(resetScroll = false): void {
    const ix = store.index;
    if (!ix) return;
    const restrict = this.o.restrict?.();
    this.result = filterLibrary(ix, this.filter, restrict);
    sortSets(ix, this.result.sets, this.setSort, this.setDesc);
    this.landed = null;
    this.findSections();
    this.buildLines();
    if (resetScroll) this.scroller.scrollTop = 0;
    this.renderHeader();
    this.measure(true);
    this.syncHere();
  }

  /** The same after a click on what's shown or how: the sets come in like a page's. */
  private runAnew(): void {
    this.run(true);
    arrive(this.body);
  }

  // ── where in the library ──────────────────────────────────────────────

  /** What a set stands under in the current sort. */
  private sectionOf(r: SetResult): Omit<Section, "at" | "n"> {
    const snap = store.snap!;
    const set = snap.sets[r.set];
    const most = (f: (m: MapRow) => number) => Math.max(...r.maps.map((mi) => f(snap.maps[mi])));
    const letter = (text: string) => {
      const c = text.trim().charAt(0).toUpperCase();
      return { label: /[A-Z]/.test(c) ? c : /\d/.test(c) ? "0–9" : "#" };
    };
    const inMonth = (ms: number | undefined, none: string) =>
      ms ? { label: monthYear.format(ms), group: String(new Date(ms).getFullYear()), short: month.format(ms) } : { label: none };
    const steps = (v: number, size: number, unit: string) => ({ label: `${Math.floor(v / size) * size} ${unit}` });
    switch (this.setSort) {
      case "title":
        return letter(set.title);
      case "artist":
        return letter(set.artist);
      case "creator":
        return letter(set.creator);
      case "sr": {
        const sr = Math.floor(most((m) => m.sr));
        return { label: `${sr}★`, color: srColor(sr + 0.5), ink: srInk(sr + 0.5) };
      }
      case "bpm":
        return steps(most((m) => m.bpm), 20, "BPM");
      case "length":
        return steps(most((m) => m.length) / 60_000, 1, "min");
      case "peak":
        return steps(most((m) => m.peak ?? 0), 5, "NPS");
      case "msd":
        return steps(most((m) => m.msd ?? 0), 2, "MSD");
      case "added":
        return inMonth(set.added, "–");
      case "ranked":
        return { label: set.ranked ? String(new Date(set.ranked).getFullYear()) : "–" };
      case "played":
        return inMonth(most((m) => m.played ?? 0), t("Not played"));
      default:
        return { label: "" };
    }
  }

  private findSections(): void {
    const out: Section[] = [];
    this.result.sets.forEach((r, i) => {
      const s = this.sectionOf(r);
      const last = out[out.length - 1];
      if (last?.label === s.label) last.n++;
      else if (s.label) out.push({ ...s, at: i, n: 1 });
    });
    this.sections = out;
    this.starts = new Map(out.map((s) => [s.at, s]));
  }

  /** The part of the library the first row on screen belongs to, on the button that jumps. */
  private syncHere(): void {
    const btn = this.el.querySelector<HTMLElement>(".lib-jump")!;
    const some = this.sections.length > 1;
    btn.hidden = !some;
    if (!some) return;
    const row = this.list.topRow();
    const at = this.layout === "list" ? this.setAtLine(row) : row * this.cols;
    let here = this.sections[0];
    if (this.landed?.top === this.scroller.scrollTop) here = this.landed.at;
    else for (const s of this.sections) if (s.at <= at) here = s;
    if (here === this.here && btn.dataset.at === String(here.at)) return;
    this.here = here;
    btn.dataset.at = String(here.at);
    btn.querySelector(".cs-label")!.textContent = here.label;
  }

  /** Which set shown (by its place) a line of the list is, or is a difficulty of. */
  private setAtLine(line: number): number {
    let at = -1;
    for (let i = 0; i <= line && i < this.lines.length; i++) if (this.lines[i].kind === "set") at++;
    return at;
  }

  /** All parts of the library, to jump to one. */
  private openBoard(anchor: HTMLElement): void {
    const groups = new Map<string, Section[]>();
    for (const s of this.sections) groups.set(s.group ?? "", [...(groups.get(s.group ?? "") ?? []), s]);
    const board = document.createElement("div");
    board.className = `board${groups.size > 1 ? " grouped" : ""}`;
    board.innerHTML = [...groups]
      .map(
        ([group, list]) => `
      <div class="board-group">${group ? `<b class="num">${esc(group)}</b>` : groups.size > 1 ? "<b></b>" : ""}
        <div class="board-tiles">${list
          .map(
            (s) => `<button type="button" class="num${s === this.here ? " on" : ""}" data-at="${s.at}"${s.color ? ` style="--bb:${s.color};--bh:${s.color};color:${s.ink}"` : ""} data-tip="${tn(s.n, "{n} set", "{n} sets")}">${esc(s.short ?? s.label)}</button>`,
          )
          .join("")}</div>
      </div>`,
      )
      .join("");
    board.addEventListener("click", (e) => {
      const b = (e.target as Element).closest<HTMLElement>("[data-at]");
      if (!b) return;
      closeMenus();
      this.jump(+b.dataset.at!);
    });
    openMenu(anchor, [], { className: "board-menu", header: board });
  }

  /** Goes to the `at`-th set shown. */
  private jump(at: number): void {
    const r = this.result.sets[at];
    if (!r) return;
    const row = this.layout === "list" ? this.lines.findIndex((l) => l.kind === "set" && l.r.set === r.set) : Math.floor(at / this.cols);
    this.list.scrollToRow(row, "start");
    this.list.update();
    const part = this.starts.get(at);
    this.landed = part ? { top: this.scroller.scrollTop, at: part } : null;
    this.syncHere();
  }

  get query(): string {
    return this.filter.text;
  }

  setQuery(q: string): void {
    if (q === this.filter.text) return;
    this.filter.text = q;
    this.run(true);
    this.o.onQuery?.(q);
  }

  /** Set indices in display order: what next/previous in the player walks through. */
  private queueSets(): number[] {
    return this.result.sets.map((r) => r.set);
  }

  /** The list's rows: every set, plus the difficulties of open sets. */
  private buildLines(): void {
    const lines: Line[] = [];
    if (this.layout === "list") {
      for (const r of this.result.sets) {
        lines.push({ kind: "set", r });
        if (!this.open.has(r.set)) continue;
        r.maps.forEach((mi, k) => lines.push({ kind: "map", set: r.set, map: mi, last: k === r.maps.length - 1, n: k }));
      }
    }
    this.lines = lines;
  }

  /** Opens or closes a set in the list. */
  private toggleSet(si: number, row?: HTMLElement | null): void {
    const opening = !this.open.has(si);
    if (opening) this.open.add(si);
    else this.open.delete(si);
    row?.classList.toggle("open", opening);
    row?.setAttribute("aria-expanded", String(opening));
    this.buildLines();
    this.opening = opening ? si : -1;
    this.list.relayout();
    this.opening = -1;
    if (!opening) return;
    // keep the opened difficulties in view (the sticky toolbar and list header cover the top)
    const first = this.lines.findIndex((l) => l.kind === "set" && l.r.set === si);
    let last = first;
    while (last + 1 < this.lines.length && this.lines[last + 1].kind === "map") last++;
    this.list.reveal(first, last, "nearest", { smooth: !reduceMotion() });
  }

  // ── keyboard ──────────────────────────────────────────────────────────

  /** From the search field into what it found. False when it found nothing. */
  focusFirst(): boolean {
    if (!this.result.sets.length) return false;
    this.focusAt(0);
    return true;
  }

  /** The tile of the `at`-th set shown, or the `at`-th line of the list. */
  private focusAt(at: number): void {
    const list = this.layout === "list";
    const last = (list ? this.lines.length : this.result.sets.length) - 1;
    at = Math.max(0, Math.min(last, at));
    const row = list ? at : Math.floor(at / this.cols);
    this.list.reveal(row, row, "nearest");
    this.list.update();
    const line = this.lines[at];
    const sel = !list
      ? `.card[data-set="${this.result.sets[at].set}"]`
      : line.kind === "set"
        ? `.lrow-set[data-set="${line.r.set}"]`
        : `.lrow-map[data-map="${line.map}"]`;
    this.body.querySelector<HTMLElement>(sel)?.focus({ preventScroll: true });
  }

  /** The arrow keys go from tile to tile, in the list from line to line. */
  private arrow(item: HTMLElement, key: string): boolean {
    const si = +item.dataset.set!;
    if (this.layout === "list") {
      const by = key === "ArrowDown" ? 1 : key === "ArrowUp" ? -1 : 0;
      if (!by) return false;
      const mi = item.classList.contains("lrow-map") ? +item.dataset.map! : -1;
      const at = this.lines.findIndex((l) => (l.kind === "map" ? l.map === mi && l.set === si : mi < 0 && l.r.set === si));
      this.focusAt(at + by);
      return true;
    }
    const by = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: this.cols, ArrowUp: -this.cols }[key];
    if (!by) return false;
    const at = this.result.sets.findIndex((r) => r.set === si) + by;
    if (at >= 0 && at < this.result.sets.length + this.cols - 1) this.focusAt(at);
    return true;
  }

  // ── layout maths ──────────────────────────────────────────────────────

  private measure(force = false): void {
    const width = this.body.clientWidth;
    if (!width) return;
    const { min, gap } = this.tiles;
    const cols = Math.max(1, Math.floor((width + gap) / (min + gap)));
    const cardW = (width - gap * (cols - 1)) / cols;
    const changed = cols !== this.cols || Math.abs(cardW - this.cardW) > 0.5;
    this.cols = cols;
    this.cardW = cardW;
    this.el.style.setProperty("--cols", String(cols));
    this.el.style.setProperty("--gap", `${gap}px`);
    if (changed || force) this.list.refresh();
    else this.list.update();
    this.syncHere();
  }

  private get tiles(): (typeof TILES)[keyof typeof TILES] {
    return TILES[this.layout === "small" ? "small" : "grid"];
  }

  private rowCount(): number {
    return this.layout === "list" ? this.lines.length : Math.ceil(this.result.sets.length / this.cols);
  }

  private rowHeight(i: number): number {
    if (this.layout !== "list") return this.tiles.height + this.tiles.gap;
    const line = this.lines[i];
    return line.kind === "set" ? SET_H : MAP_H + (line.last ? GROUP_GAP : 0);
  }

  /** Grid rows are keyed by position; list rows by what they show, so opening a set only moves the rows below. */
  private rowKey(i: number): string {
    if (this.layout !== "list") return `g${i}`;
    const line = this.lines[i];
    return line.kind === "set" ? `s${line.r.set}` : `m${line.map}`;
  }

  // ── rendering ─────────────────────────────────────────────────────────

  private renderRow(i: number, row: HTMLElement): void {
    if (this.layout !== "list") {
      const start = i * this.cols;
      const items = this.result.sets.slice(start, start + this.cols);
      row.className = "vrow grid-row";
      row.innerHTML = items.map((r, k) => setTile(r.set, { maps: r.maps, small: this.layout === "small", mark: this.starts.get(start + k), draggable: true })).join("");
    } else {
      const line = this.lines[i];
      delete row.dataset.map;
      if (line.kind === "set") {
        const open = this.open.has(line.r.set);
        row.className = `vrow lrow lrow-set${open ? " open" : ""}`;
        row.dataset.set = String(line.r.set);
        row.tabIndex = 0;
        row.draggable = true;
        row.setAttribute("role", "button");
        row.setAttribute("aria-expanded", String(open));
        row.innerHTML = this.setRowHtml(line.r);
      } else {
        row.className = `vrow lrow lrow-map${line.last ? " last" : ""}${line.set === this.opening ? " enter" : ""}`;
        row.dataset.set = String(line.set);
        row.dataset.map = String(line.map);
        row.tabIndex = 0;
        row.draggable = true;
        row.setAttribute("role", "button");
        row.removeAttribute("aria-expanded");
        row.style.setProperty("--n", String(Math.min(line.n, 8)));
        row.innerHTML = this.mapRowHtml(line.map);
      }
    }
    this.syncPlaying(row);
  }

  private setRowHtml(r: SetResult): string {
    const snap = store.snap!;
    const set = snap.sets[r.set];
    const unicode = store.prefs.unicode;
    const maps = r.maps.map((mi) => snap.maps[mi]);
    let lo = Infinity;
    let hi = 0;
    let bpmLo = Infinity;
    let bpmHi = 0;
    let len = 0;
    let played = 0;
    let best: MapRow["best"];
    for (const m of maps) {
      lo = Math.min(lo, m.sr);
      hi = Math.max(hi, m.sr);
      bpmLo = Math.min(bpmLo, m.bpm);
      bpmHi = Math.max(bpmHi, m.bpm);
      len = Math.max(len, m.length);
      played = Math.max(played, m.played ?? 0);
      if (m.best && (!best || gradeOrder(m.best) > gradeOrder(best))) best = m.best;
    }
    const STRIP_MAX = 14;
    const strip = maps
      .slice(0, STRIP_MAX)
      .map((m) => `<i${m.sr >= 7.7 ? ` class="deep"` : ""} style="--c:${srColor(m.sr)}"></i>`)
      .join("");
    const total = set.maps.filter((mi) => this.filter.showHidden || !snap.maps[mi].hidden).length;
    const count = maps.length < total ? t("{shown} of {n}", { shown: maps.length, n: total }) : tn(maps.length, "{n} diff", "{n} diffs");
    const bpmText = Math.round(bpmLo) === Math.round(bpmHi) ? bpm(bpmHi) : `${bpm(bpmLo)}–${bpm(bpmHi)}`;
    const bg = set.bg;
    const g = best ? rankInfo(best.rank) : null;
    return `
      <div class="l-chev">${icon("chevron-right")}</div>
      <div class="l-art"><div class="t-art${bg ? "" : " img-missing"}">${bg ? `<img src="${thumbUrl(bg, 160)}" alt="" loading="lazy" decoding="async" />` : ""}<button class="t-play" type="button" aria-label="${t("Play")}">${icon("play", "ic-play")}${icon("pause", "ic-pause")}</button></div></div>
      <div class="l-title"><div class="t-title">${esc(displayTitle(set, unicode))}</div><div class="t-sub">${esc(displayArtist(set, unicode))}</div></div>
      <div class="l-creator hide-1">${esc(set.creator)}</div>
      <div class="l-diffs"><span class="card-strip">${strip}</span><span class="t-sub num">${spans([count, esc(keysText(maps))])}</span></div>
      <div class="l-sr">${lo < hi ? `<span class="l-lo num">${stars(lo)} –</span>` : ""}${srChip(hi)}</div>
      <div class="l-num num">${bpmText}</div>
      <div class="l-num num">${duration(len)}</div>
      <div class="l-date hide-2">${this.dateText(set.added, set.ranked, played)}</div>
      <div class="l-best">${g ? `<span class="grade" style="--c:${g.color}">${g.label}</span>` : `<span class="t-none">–</span>`}</div>
      <div class="l-open"><button class="icon-btn sm" type="button" data-open data-tip="${t("Open set")}" aria-label="${t("Open set")}">${icon("arrow-right")}</button></div>`;
  }

  /** The date column's value for the current sort. */
  private dateText(added: number | undefined, ranked: number | undefined, played: number): string {
    switch (this.setSort) {
      case "played":
        return played ? relativeTime(played) : `<span class="t-none">${t("never")}</span>`;
      case "ranked":
        return ranked ? date(ranked) : `<span class="t-none">–</span>`;
      default:
        return added ? relativeTime(added) : `<span class="t-none">–</span>`;
    }
  }

  private mapRowHtml(mi: number): string {
    const m = store.snap!.maps[mi];
    const best = m.best ? rankInfo(m.best.rank) : null;
    const mania = m.mode === 3;
    const pat = mapPatternText(m);
    return `
      <div class="lmap">
        <span class="d-keys">${esc(keysOrMode(m))}</span>
        <span class="d-sr">${srChip(m.sr)}</span>
        <span class="d-name"><b>${esc(m.version)}</b>${m.dan || pat ? `<span class="t-pat facts">${spans([m.dan ? esc(shortDan(m.dan, holdRatio(m))) : "", esc(pat)])}</span>` : ""}</span>
        <span class="d-num hide-2"><i>OD</i>${fmt1(m.od)}</span>
        <span class="d-num hide-1"><i>HP</i>${fmt1(m.hp)}</span>
        <span class="d-num">${num(m.objects)}<i>${mania ? t("notes") : t("objects")}</i></span>
        <span class="d-num hide-1">${m.peak !== undefined ? `${fixed(m.peak, 1)}<i>${t("peak")}</i>` : `<span class="t-none">–</span>`}</span>
        <span class="d-num hide-2"><i>${HOLDS[m.mode] ?? t("Holds")}</i>${Math.round(holdRatio(m) * 100)}%</span>
        <span class="d-best">${best ? `<span class="grade" style="--c:${best.color}">${best.label}</span><span class="t-acc num">${pct(m.best!.acc)}</span>` : `<span class="t-none">${t("not played")}</span>`}</span>
        <span class="d-go">${icon("arrow-right")}</span>
      </div>`;
  }

  private renderHeader(): void {
    const snap = store.snap!;
    const restrict = this.o.restrict?.();
    const totalSets = restrict ? new Set([...restrict].map((mi) => snap.maps[mi].set)).size : snap.sets.filter((s) => s.maps.length).length;
    const totalMaps = restrict ? restrict.size : snap.maps.length;
    const { sets, mapCount } = this.result;
    const filtered = sets.length !== totalSets || mapCount !== totalMaps;
    const countEl = this.el.querySelector(".lib-count")!;
    const extra = this.o.subtitle?.();
    countEl.textContent = filtered ? tn(totalSets, "{shown} of {n} set", "{shown} of {n} sets", { shown: num(sets.length) }) : tn(totalSets, "{n} set", "{n} sets");

    // active filter summary, in words
    const words: string[] = [];
    if (this.filter.status.length) {
      words.push(STATUS_FILTERS.filter((s) => s.values.every((v) => this.filter.status.includes(v))).map((s) => s.label).join(", "));
    }
    if (this.filter.srMin > 0 || this.filter.srMax < Infinity) {
      words.push(this.filter.srMax < Infinity ? t("{min}–{max} stars", { min: fixed(this.filter.srMin, 1), max: fixed(this.filter.srMax, 1) }) : t("{min}+ stars", { min: fixed(this.filter.srMin, 1) }));
    }
    if (this.filter.played !== "any") words.push(this.filter.played === "played" ? t("Played") : t("Not played"));
    if (this.filter.showHidden) words.push(t("Including hidden"));
    const q = parseQuery(this.filter.text);
    if (q.conds.length) words.push(tn(q.conds.length, "Query: {n} filter", "Query: {n} filters"));
    // the main library can keep a search as a smart collection, ruleset and keys included
    const savable = !!this.o.onSmartSaved;
    const searching = savable && (words.length > 0 || !!this.filter.text.trim() || this.filter.mode !== -1 || this.filter.keys.length > 0);
    if (savable && q.terms.length) words.unshift(`"${q.terms.join(" ")}"`);
    this.el.querySelector<HTMLElement>(".lib-title-row")!.dataset.tip = `${tn(mapCount, "{n} difficulty", "{n} difficulties")}${extra ? `, ${extra}` : ""}`;
    const active = this.el.querySelector<HTMLElement>(".lib-active")!;
    active.hidden = !words.length && !searching && !this.editing;
    const save = this.editing
      ? `<span class="lib-editing">${t("Editing {name}", { name: `<b>${esc(this.editing.name)}</b>` })}</span><button class="btn btn-sm btn-primary lib-smart-update" type="button">${t("Save search")}</button><button class="btn btn-ghost btn-sm lib-smart-stop" type="button">${t("Done")}</button>`
      : searching
        ? `<button class="btn btn-ghost btn-sm lib-smart-save" type="button">${icon("collection")}<span>${t("Save as smart collection")}</span></button>`
        : "";
    active.innerHTML = `<span class="lib-active-words">${words.map((w) => `<span>${esc(w)}</span>`).join("")}</span>${save}${words.length ? `<button class="btn btn-ghost btn-sm lib-reset" type="button">${t("Reset filters")}</button>` : ""}`;
    const filterCount = (this.filter.status.length ? 1 : 0) + (this.filter.played !== "any" ? 1 : 0) + (this.filter.showHidden ? 1 : 0);
    const fb = this.el.querySelector<HTMLElement>(".lib-filters-btn")!;
    fb.classList.toggle("active", filterCount > 0);
    fb.querySelector("span")!.textContent = filterCount ? `${t("Filters")} (${filterCount})` : t("Filters");

    // list header: the sortable columns sort the sets, like the sort menu
    const th = this.el.querySelector<HTMLElement>(".lib-list-head")!;
    th.hidden = this.layout !== "list";
    if (this.layout === "list") {
      const dateSort: SetSort = DATE_COLUMN[this.setSort] ? this.setSort : "added";
      th.innerHTML = LIST_COLUMNS.map((c) => {
        if (!c.key) return `<div class="th-blank ${c.cls}">${c.label}</div>`;
        const key = c.key === "date" ? dateSort : c.key;
        const label = c.key === "date" ? DATE_COLUMN[dateSort]! : c.label;
        const on = key === this.setSort;
        return `<button type="button" class="th ${c.cls}${on ? " on" : ""}" data-sort="${key}"${c.tip ? ` data-tip="${esc(c.tip)}"` : ""}>${label}${on ? icon(this.setDesc ? "arrow-down" : "arrow-up", "th-dir") : ""}</button>`;
      }).join("");
    }

    // empty state
    const empty = this.el.querySelector<HTMLElement>(".lib-empty")!;
    const none = sets.length === 0;
    empty.hidden = !none;
    if (none) {
      const anyFilter = filtered || this.filter.text;
      empty.innerHTML = anyFilter
        ? `${icon("search-duo")}<div class="empty-title">${t("Nothing matches")}</div><div class="empty-sub">${t("Try fewer words or loosen a filter.")}</div><button class="btn btn-sm lib-reset" type="button">${t("Reset search and filters")}</button>`
        : `${icon("collection-duo")}<div class="empty-title">${t("Nothing here yet")}</div><div class="empty-sub">${esc(this.o.emptyHint ?? "")}</div>`;
    }
  }

  private syncControls(): void {
    const el = this.el;
    el.dataset.layout = this.layout;
    el.querySelectorAll<HTMLElement>(".lib-modes button").forEach((b) => b.classList.toggle("active", +b.dataset.mode! === this.filter.mode));
    el.querySelectorAll<HTMLElement>(".lib-layout button").forEach((b) => b.classList.toggle("active", b.dataset.layout === this.layout));
    const keysEl = el.querySelector<HTMLElement>(".lib-keys")!;
    keysEl.hidden = this.filter.mode !== 3;
    keysEl.querySelectorAll<HTMLElement>("button").forEach((b) => b.classList.toggle("active", this.filter.keys.includes(+b.dataset.keys!)));
    el.querySelector(".lib-dock")!.classList.toggle("active", !store.prefs.sidebarCollapsed);
    this.syncSortUi();
    this.syncStars();
  }

  /** Marks the playing set's card/row. */
  private syncPlaying(scope: ParentNode = this.body): void {
    const np = player.now;
    const playing = player.playing;
    scope.querySelectorAll<HTMLElement>(".playing").forEach((n) => n.classList.remove("playing", "paused"));
    if (!np) return;
    const sel = `:is(.card, .lrow-set)[data-set="${np.set}"]`;
    const nodes = scope instanceof HTMLElement && scope.matches(sel) ? [scope] : [...scope.querySelectorAll<HTMLElement>(sel)];
    nodes.forEach((n) => {
      n.classList.add("playing");
      n.classList.toggle("paused", !playing);
    });
  }

  // ── events ────────────────────────────────────────────────────────────

  private bind(): void {
    const el = this.el;

    el.querySelector(".lib-modes")!.addEventListener("click", (e) => {
      const b = (e.target as Element).closest<HTMLElement>("[data-mode]");
      if (!b) return;
      this.filter.mode = +b.dataset.mode!;
      if (this.filter.mode !== 3) this.filter.keys = [];
      if (this.o.persistent) setPrefs({ mode: this.filter.mode, keys: this.filter.keys });
      this.syncControls();
      this.runAnew();
    });

    el.querySelector(".lib-keys")!.addEventListener("click", (e) => {
      const b = (e.target as Element).closest<HTMLElement>("[data-keys]");
      if (!b) return;
      const k = +b.dataset.keys!;
      const keys = new Set(this.filter.keys);
      // plain click = only this key count; ctrl/shift-click = add/remove
      if ((e as MouseEvent).ctrlKey || (e as MouseEvent).shiftKey || (e as MouseEvent).metaKey) {
        if (keys.has(k)) keys.delete(k);
        else keys.add(k);
      } else if (keys.size === 1 && keys.has(k)) keys.clear();
      else {
        keys.clear();
        keys.add(k);
      }
      this.filter.keys = [...keys].sort((a, b) => a - b);
      if (this.o.persistent) setPrefs({ keys: this.filter.keys });
      this.syncControls();
      this.runAnew();
    });

    el.querySelector(".lib-layout")!.addEventListener("click", (e) => {
      const b = (e.target as Element).closest<HTMLElement>("[data-layout]");
      if (!b || b.dataset.layout === this.layout) return;
      this.layout = b.dataset.layout as LibraryLayout;
      setPrefs({ layout: this.layout });
      this.syncControls();
      this.runAnew();
    });

    el.querySelector(".lib-sort-dir")!.addEventListener("click", () => {
      this.setDesc = !this.setDesc;
      if (this.o.persistent) setPrefs({ sortDesc: this.setDesc });
      this.syncControls();
      this.runAnew();
    });

    el.querySelector(".lib-dock")!.addEventListener("click", () => setPrefs({ sidebarCollapsed: !store.prefs.sidebarCollapsed }));
    el.querySelector(".lib-filters-btn")!.addEventListener("click", (e) => this.openFilters(e.currentTarget as HTMLElement));
    el.querySelector(".lib-shown")!.addEventListener("click", (e) => this.shownMenu(e.currentTarget as HTMLElement));

    el.addEventListener("click", (e) => {
      const t = e.target as Element;
      if (t.closest(".lib-smart-save")) return void this.saveSmart();
      if (t.closest(".lib-smart-update") && this.editing) {
        const id = this.editing.id;
        void updateSmartCollection(id, this.filter).then((ok) => ok && this.stopEditing());
        return;
      }
      if (t.closest(".lib-smart-stop")) return this.stopEditing();
      if (t.closest(".lib-reset")) {
        const hadText = !!this.filter.text;
        this.filter = { ...DEFAULT_FILTER, mode: this.filter.mode, keys: this.filter.keys };
        this.syncControls();
        this.run(true);
        if (hadText) this.o.onQuery?.("");
        return;
      }
      const th = t.closest<HTMLElement>(".th[data-sort]");
      if (th) {
        const key = th.dataset.sort as SetSort;
        if (key !== this.setSort) return this.setSortKey(key);
        this.setDesc = !this.setDesc;
        if (this.o.persistent) setPrefs({ sortDesc: this.setDesc });
        this.syncControls();
        this.run();
        return;
      }
      const play = t.closest(".card-play, .t-play");
      const item = t.closest<HTMLElement>(".card, .lrow");
      if (!item) return;
      const si = +item.dataset.set!;
      const mi = item.dataset.map !== undefined ? +item.dataset.map : undefined;
      if (play) {
        e.stopPropagation();
        player.playSet(si, mi, this.queueSets());
        return;
      }
      if (item.classList.contains("lrow-set") && !t.closest("[data-open]")) return this.toggleSet(si, item);
      openSet(si, mi);
    });

    // double-click a set row: straight to the set page
    el.addEventListener("dblclick", (e) => {
      const t = e.target as Element;
      const item = t.closest<HTMLElement>(".lrow-set");
      if (item && !t.closest("button")) openSet(+item.dataset.set!);
    });

    el.addEventListener("keydown", (e) => {
      const item = (e.target as Element).closest<HTMLElement>(".card, .lrow");
      if (!item || e.target !== item || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key.startsWith("Arrow")) {
        if (this.arrow(item, e.key)) e.preventDefault();
        return;
      }
      if (e.key !== "Enter" && e.key !== " ") return;
      e.preventDefault();
      const si = +item.dataset.set!;
      if (e.key === " " && item.classList.contains("card")) {
        e.stopPropagation(); // the player's own Space
        player.playSet(si, +item.dataset.map!, this.queueSets());
      } else if (item.dataset.map !== undefined) openSet(si, +item.dataset.map);
      else if (e.key === "Enter" && e.shiftKey) openSet(si);
      else this.toggleSet(si, item);
    });

    el.addEventListener("contextmenu", (e) => {
      const item = (e.target as Element).closest<HTMLElement>(".card, .lrow");
      if (!item) return;
      e.preventDefault();
      const mi = item.matches(".lrow-map") ? +item.dataset.map! : undefined;
      setMenu({ x: e.clientX, y: e.clientY }, +item.dataset.set!, mi, { onSearch: (q) => this.setQuery(q), collection: this.o.collection });
    });

    // dragging a set (its matching difficulties) or a difficulty, onto a collection in the sidebar
    el.addEventListener("dragstart", (e) => {
      const item = (e.target as Element).closest<HTMLElement>(".card, .lrow");
      if (!item || !e.dataTransfer) return;
      const si = +item.dataset.set!;
      const maps = item.matches(".lrow-map") ? [+item.dataset.map!] : (this.result.sets.find((r) => r.set === si)?.maps ?? []);
      e.dataTransfer.setData(DRAG_TYPE, JSON.stringify(maps.map((mi) => store.snap!.maps[mi].id)));
      e.dataTransfer.setData("text/plain", displayTitle(store.snap!.sets[si], store.prefs.unicode));
      e.dataTransfer.effectAllowed = "copy";
      document.body.classList.add("dragging-maps");
    });
    el.addEventListener("dragend", () => document.body.classList.remove("dragging-maps"));

    // fade images in once decoded; mark failures
    this.body.addEventListener("load", (e) => (e.target as HTMLElement).classList?.add("loaded"), true);
    this.body.addEventListener(
      "error",
      (e) => {
        const img = e.target as HTMLImageElement;
        if (img.tagName !== "IMG") return;
        // a thumbnail dropped for newer ones (scrolled past while it waited): ask again if the
        // card is still here
        const tries = Number(img.dataset.retry ?? 0);
        if (img.src.includes("/thumb/") && tries < 3) {
          img.dataset.retry = String(tries + 1);
          setTimeout(() => {
            if (img.isConnected) img.src = `${img.src.replace(/\?.*$/, "")}?r=${tries + 1}`;
          }, 300 * (tries + 1));
          return;
        }
        img.parentElement?.classList.add("img-missing");
      },
      true,
    );
  }

  private setSortKey(v: SetSort): void {
    this.setSort = v;
    this.setDesc = DESC_FIRST.has(v);
    if (this.o.persistent) setPrefs({ sort: v, sortDesc: this.setDesc });
    this.syncControls();
    this.runAnew();
  }

  private openFilters(anchor: HTMLElement): void {
    // A menu hosts the status list; the star range + played toggle live in a custom panel row.
    const f = this.filter;
    const entries: MenuEntry[] = [{ group: t("Status") }];
    for (const s of STATUS_FILTERS) {
      entries.push({
        label: s.label,
        checked: s.values.every((v) => f.status.includes(v)),
        keepOpen: true,
        action: () => {
          const on = s.values.every((v) => f.status.includes(v));
          const set = new Set(f.status);
          for (const v of s.values) on ? set.delete(v) : set.add(v);
          f.status = [...set];
          this.run(true);
          return !on;
        },
      });
    }
    entries.push({ group: t("Plays") });
    for (const p of [
      { v: "any", label: t("Any") },
      { v: "played", label: t("Played") },
      { v: "unplayed", label: t("Not played") },
    ] as const) {
      entries.push({
        label: p.label,
        checked: f.played === p.v,
        keepOpen: true,
        radio: "played",
        action: () => {
          f.played = p.v;
          this.run(true);
        },
      });
    }
    entries.push("sep", {
      label: t("Show hidden difficulties"),
      checked: f.showHidden,
      keepOpen: true,
      action: () => {
        f.showHidden = !f.showHidden;
        this.run(true);
        return f.showHidden;
      },
    });
    openMenu(anchor, entries, { minWidth: 260, className: "filters-menu" });
  }

  private renderTitle(): void {
    this.el.querySelector(".view-title")!.textContent = typeof this.o.title === "function" ? this.o.title() : this.o.title;
  }

  /** The collection behind it changed: title and contents again. */
  refresh(): void {
    this.renderTitle();
    this.run();
  }

  /** What can be done with every set shown now (the filters and search as they are). */
  private shownMenu(at: HTMLElement): void {
    const snap = store.snap;
    if (!snap) return;
    const sets = this.result.sets;
    const lazer = sets.filter((r) => snap.sets[r.set].from !== "stable");
    const filtered = this.isFiltered();
    const what = this.o.collection || this.o.restrict ? t("sets in this collection") : filtered ? t("sets shown here") : t("sets in your library");
    openMenu(
      at,
      [
        { group: tn(sets.length, "{n} set shown", "{n} sets shown") },
        {
          label: t("Add all to a collection…"),
          icon: "collection",
          disabled: !sets.length,
          action: () => collectionPicker(at, sets.flatMap((r) => r.maps)),
        },
        "sep",
        {
          label: t("Delete in osu!lazer…"),
          icon: "trash",
          danger: true,
          hint: lazer.length === sets.length ? undefined : t("{n} of them", { n: num(lazer.length) }),
          disabled: !lazer.length,
          action: () => openDeleteWindow({ what, sets: lazer.map((r) => r.set) }),
        },
      ],
      { minWidth: 240 },
    );
  }

  /** Whether a filter or search narrows the list now. */
  private isFiltered(): boolean {
    const f = this.filter;
    return !!f.text.trim() || f.mode !== -1 || f.keys.length > 0 || f.status.length > 0 || f.srMin > 0 || f.srMax < Infinity || f.played !== "any" || f.showHidden;
  }

  /** Saves what's filtered now as a smart collection, named by its search. */
  private async saveSmart(): Promise<void> {
    const q = parseQuery(this.filter.text);
    const guess = [this.filter.mode === 3 && this.filter.keys.length ? this.filter.keys.map((k) => `${k}K`).join(" ") : "", this.filter.text.trim()].filter(Boolean).join(" ");
    const name = await uiPrompt(t("It fills itself with whatever in your library matches these filters, now and after every import."), {
      title: t("Save as smart collection"),
      value: guess || (q.conds.length ? t("Smart collection") : ""),
      placeholder: t("Name"),
      confirmLabel: t("Save"),
    });
    if (!name) return;
    const id = await createSmartCollection(name, this.filter);
    if (id) this.o.onSmartSaved?.(id);
  }

  /** Puts a smart collection's search in the filters, to change it and save it back. */
  editSmart(id: string, name: string, filter: FilterState): void {
    const hadText = this.filter.text;
    this.editing = { id, name };
    this.filter = { ...filter, keys: [...filter.keys], status: [...filter.status] };
    this.syncControls();
    this.run(true);
    if (hadText !== filter.text) this.o.onQuery?.(filter.text);
  }

  private stopEditing(): void {
    this.editing = null;
    this.renderHeader();
  }

  /** Called when the view becomes visible again. */
  shown(): void {
    this.measure();
    this.syncPlaying();
  }

  destroy(): void {
    this.offs.forEach((f) => f());
    this.list.destroy();
    this.el.remove();
  }
}

const month = new Intl.DateTimeFormat(locale, { month: "short" });
const monthYear = new Intl.DateTimeFormat(locale, { month: "short", year: "numeric" });

/** What counts as a hold, per ruleset: sliders, drumrolls, long notes. */
const HOLDS: Record<number, string> = { 0: t("Sliders"), 1: t("Rolls"), 3: "LN" };

const fmt1 = (v: number): string => fixed(v, Number.isInteger(Math.round(v * 10) / 10) ? 0 : 1);

/** "7K", "4K / 7K", or the ruleset when it isn't mania. */
function keysText(maps: MapRow[]): string {
  const keys = [...new Set(maps.filter((m) => m.mode === 3).map((m) => Math.round(m.cs)))].sort((a, b) => a - b);
  const modes = new Set(maps.map((m) => m.mode));
  if (keys.length && modes.size === 1) return keys.length > 3 ? `${keys[0]}–${keys[keys.length - 1]}K` : keys.map((k) => `${k}K`).join(" / ");
  if (modes.size === 1) return modeLabel(maps[0].mode).replace("osu!", "") || "osu!";
  return t("{n} modes", { n: modes.size });
}
