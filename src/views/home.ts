/* home.ts — the start page. On top the stage: where you left off (the last play from osu!lazer, else the
 * last set played) beside its cover, and over the cover the last seven days as a 7K playfield, a lane a
 * day and a note a play. Below it this session's plays, your goals, and rows of maps: played and added
 * lately, quick picks to jump into, your collections, and the sets you play most and haven't played in a
 * while. Everything comes from the local library, the replays lazer saved (live.ts) and the history.
 */
import { api, onLivePlay, thumbUrl } from "../lib/api";
import type { Attempt } from "../lib/attempts";
import { follow } from "../lib/tosu-follow";
import { displayArtist, displayTitle, duration, esc, pct, rankInfo, relativeTime, srChip, srColor, stars } from "../lib/format";
import { events, setPrefs, store } from "../lib/store";
import type { LivePlay, Play, SetRow } from "../lib/types";
import { isBest, playMods, rankNumber, sessionStart, summary } from "../lib/live";
import { collectionMaps, collectionEvents, fumenCollections } from "../lib/collections";
import { currentContext, goalEvents, goalsNow } from "../lib/goals-store";
import { goalNow, goalTarget, goalTitle, goalValue, progress } from "../lib/goals";
import { historyEvents, historyNow, loadHistory, playTarget } from "../lib/history";
import { go } from "../lib/router";
import { player, setRestingArt } from "../player";
import { icon } from "../ui/icons";
import { ringHtml } from "../ui/result";
import { playTile, setTile, spreadNav } from "../ui/set-tile";
import { openSet, setMenu } from "./actions";
import { locale, t, tn } from "../lib/i18n";

const SHELF_SIZE = 24;
const LIST_SIZE = 5;
/** two rows of them at the widest (home.css hides what a narrower window has no place for) */
const PICKS = 14;
/** this session's plays shown at most */
const SESSION_SIZE = 30;
/** notes a lane of the week holds; in a busier week a note stands for several plays */
const LANE_NOTES = 18;
/** the last play stays "where you left off" this long */
const CONTINUE_FOR = 3 * 86_400_000;
const WEEK = 7 * 86_400_000;

interface Shelf {
  key: string;
  title: string;
  sets: number[];
  /** small third line under a card */
  meta: (si: number) => string;
}

type Tile = "last" | "week" | "session" | "goals" | "collections";

function greeting(hour: number): [before: string, after: string] {
  if (hour >= 5 && hour < 11) return [t("Good morning"), ""];
  if (hour >= 11 && hour < 14) return [t("Hello"), ""];
  if (hour >= 14 && hour < 18) return [t("Good afternoon"), ""];
  if (hour >= 18 && hour < 23) return [t("Good evening"), ""];
  return [t("Still up"), "?"];
}

export class HomeView {
  readonly el: HTMLElement;
  private offs: (() => void)[] = [];
  /** quick picks by set id, so they survive a rescan (indices shift) */
  private pickIds: string[] = [];
  private picks: number[] = [];
  private hello = "";
  /** plays from lazer's replays, the last week, newest first */
  private live: LivePlay[] = [];
  /** they're read: until then the stage waits, so it doesn't show one map and then another */
  private liveRead = false;
  /** tries this week (through tosu, lib/attempts), newest first */
  private tries: Attempt[] = [];
  /** sets per shelf and list, for playing them in order */
  private lists = new Map<string, number[]>();

  constructor() {
    this.el = document.createElement("section");
    this.el.className = "view home-view";
    this.render();
    this.bind();
    void this.loadLive();
    this.offs.push(
      events.on("library", () => this.render()),
      events.on("prefs", (p) => {
        if ("unicode" in p || "mode" in p) this.render();
        if ("companion" in p) this.renderTile("session");
      }),
      collectionEvents.on("collections", () => this.renderTile("collections")),
      goalEvents.on("goals", () => this.renderTile("goals")),
      historyEvents.on("history", () => {
        this.renderTile("week");
        this.renderTile("goals");
      }),
      player.bus.on("track", () => this.syncPlaying()),
      player.bus.on("state", () => this.syncPlaying()),
    );
    void onLivePlay(() => void this.loadLive()).then((off) => this.offs.push(off));
    this.offs.push(
      follow.bus.on("attempt", (a) => {
        this.tries.unshift(a);
        this.renderTile("session");
      }),
    );
  }

  private async loadLive(): Promise<void> {
    this.live = await api.livePlays(Date.now() - WEEK).catch(() => []);
    this.tries = await api.attemptsSince(Date.now() - WEEK).catch(() => []);
    this.liveRead = true;
    this.renderTile("last");
    this.renderTile("session");
  }

  // ── data ──────────────────────────────────────────────────────────────

  /** Sets to show: the ruleset you picked in the library (if any), with difficulties. */
  private pool(): number[] {
    const snap = store.snap!;
    const mode = store.prefs.mode;
    const out: number[] = [];
    snap.sets.forEach((s, si) => {
      if (!s.maps.length) return;
      if (mode >= 0 && !s.maps.some((mi) => snap.maps[mi].mode === mode)) return;
      out.push(si);
    });
    return out;
  }

  private lastPlayed(si: number): number {
    const snap = store.snap!;
    return snap.sets[si].maps.reduce((m, mi) => Math.max(m, snap.maps[mi].played ?? 0), 0);
  }

  private plays(si: number): number {
    const snap = store.snap!;
    return snap.sets[si].maps.reduce((n, mi) => n + (snap.maps[mi].best?.plays ?? 0), 0);
  }

  private shelves(pool: number[]): Shelf[] {
    const snap = store.snap!;
    const lastPlayed = (si: number) => this.lastPlayed(si);
    const plays = (si: number) => this.plays(si);
    const top = (score: (si: number) => number, keep: (si: number) => boolean = () => true) =>
      pool
        .filter(keep)
        .map((si) => [si, score(si)] as const)
        .sort((a, b) => b[1] - a[1])
        .slice(0, SHELF_SIZE)
        .map(([si]) => si);
    const monthAgo = Date.now() - 30 * 86_400_000;
    return [
      {
        key: "played",
        title: t("Recently played"),
        sets: top(lastPlayed, (si) => lastPlayed(si) > 0),
        meta: (si) => relativeTime(lastPlayed(si)),
      },
      {
        key: "added",
        title: t("Recently added"),
        sets: top((si) => snap.sets[si].added ?? 0),
        meta: (si) => (snap.sets[si].added ? relativeTime(snap.sets[si].added!) : ""),
      },
      {
        key: "most",
        title: t("Most played"),
        sets: top(plays, (si) => plays(si) > 1),
        meta: (si) => tn(plays(si), "{n} play", "{n} plays"),
      },
      {
        key: "again",
        title: t("Haven't played in a while"),
        sets: top(plays, (si) => plays(si) > 1 && lastPlayed(si) > 0 && lastPlayed(si) < monthAgo),
        meta: (si) => relativeTime(lastPlayed(si)),
      },
    ];
  }

  /** Random sets with artwork and audio; keeps earlier picks that still exist. */
  private pickSets(pool: number[], reroll = false): number[] {
    const snap = store.snap!;
    const byId = new Map<string, number>();
    pool.forEach((si) => byId.set(snap.sets[si].id, si));
    const want = PICKS;
    const picked = reroll ? [] : this.pickIds.map((id) => byId.get(id)).filter((si): si is number => si !== undefined);
    const usable = pool.filter((si) => snap.sets[si].bg && (snap.sets[si].audio || snap.sets[si].maps.some((mi) => snap.maps[mi].audio)));
    const taken = new Set(picked);
    for (let tries = 0; picked.length < want && tries < want * 20 && usable.length > taken.size; tries++) {
      const si = usable[Math.floor(Math.random() * usable.length)];
      if (taken.has(si)) continue;
      taken.add(si);
      picked.push(si);
    }
    this.pickIds = picked.map((si) => snap.sets[si].id);
    return picked;
  }

  /** the library's set behind a play, or -1 */
  private setOf(p: LivePlay): number {
    return p.set ? store.snap!.sets.findIndex((s) => s.id === p.set) : -1;
  }

  // ── rendering ─────────────────────────────────────────────────────────

  private render(): void {
    const snap = store.snap;
    if (!snap) return;
    const pool = this.pool();
    const shelves = this.shelves(pool);
    this.picks = this.pickSets(pool);
    this.lists = new Map(shelves.map((s) => [s.key, s.sets]));
    const [before, after] = greeting(new Date().getHours());
    this.hello = before;
    const name = snap.user?.name;
    const total = snap.sets.filter((s) => s.maps.length).length;
    const shelf = (key: string) => shelves.find((s) => s.key === key)!;

    this.el.innerHTML = `
      <header class="hero home-stage">
        <div class="home-last" data-tile="last"></div>
        <div class="home-hello">
          <h1>${esc(before)}${name ? `, ${esc(name)}` : ""}${esc(after)}</h1>
          <p class="meta-line num"><span>${tn(total, "{n} beatmap set", "{n} beatmap sets")}</span><span>${tn(snap.maps.length, "{n} difficulty", "{n} difficulties")}</span></p>
        </div>
        <button class="wk" type="button" data-tile="week" data-go="history" aria-label="${t("History")}"></button>
      </header>
      <div class="home-body">${
        pool.length
          ? `
            <section class="section" data-tile="session"></section>
            <section class="section" data-tile="goals"></section>
            ${this.shelfHtml(shelf("played"))}
            ${this.picksHtml()}
            ${this.shelfHtml(shelf("added"))}
            <section class="section" data-tile="collections"></section>
            <div class="home-ranks">${this.listHtml(shelf("most"), true)}${this.listHtml(shelf("again"), false)}</div>`
          : `<div class="empty-state"><div class="empty-title">${t("Nothing to show yet")}</div><div class="empty-sub">${
              store.prefs.mode >= 0 ? t("No sets for the ruleset picked in your library.") : t("Your library is empty.")
            }</div></div>`
      }</div>`;
    for (const key of ["last", "week", "session", "goals", "collections"] as const) this.renderTile(key);
    this.renderPicks(false);
    this.syncPagers();
    this.syncPlaying();
  }

  private renderTile(key: Tile): void {
    const el = this.el.querySelector<HTMLElement>(`[data-tile="${key}"]`);
    if (!el || !store.snap) return;
    const html = { last: () => this.lastHtml(), week: () => this.weekHtml(), session: () => this.sessionHtml(), goals: () => this.goalsHtml(), collections: () => this.collectionsHtml() }[key]();
    el.innerHTML = html;
    el.hidden = !html;
    if (key === "last") this.syncPlaying(el);
    if (key === "session") this.syncPagers();
  }

  /** where you left off: the last play from lazer, else the last set played, else the newest */
  private lastHtml(): string {
    const snap = store.snap!;
    const unicode = store.prefs.unicode;
    if (!this.liveRead) return "";
    const recent = this.live.find((p) => Date.now() - p.date < CONTINUE_FOR && this.setOf(p) >= 0);
    const si = recent ? this.setOf(recent) : (this.lists.get("played")?.[0] ?? this.lists.get("added")?.[0] ?? -1);
    if (si < 0) return `<div class="hero-text"><div class="hero-kicker">${t("Nothing played yet")}</div></div>`;
    const set: SetRow = snap.sets[si];
    const last = recent?.date ?? this.lastPlayed(si);
    const when = last || set.added;
    const label = recent ? t("Where you left off") : last ? t("Last played") : t("New in your library");
    // the colour "from the artwork" follows it while nothing plays
    setRestingArt(set.bg ? thumbUrl(set.bg, 360) : null);
    const mi = recent?.map ? set.maps.find((i) => snap.maps[i].id === recent.map) : undefined;
    const g = recent ? rankInfo(rankNumber(recent.rank)) : null;
    const delta = !recent || recent.bestBefore === null ? null : recent.accuracy - recent.bestBefore;
    const best = !!recent && isBest(recent);
    return `
      <div class="hero-art">${set.bg ? `<img class="parallax" src="${thumbUrl(set.bg, 1280)}" alt="" decoding="async" />` : ""}</div>
      <div class="hero-text" data-set="${si}">
        <div class="hero-kicker"><b>${esc(label)}</b>${when ? `<span>${relativeTime(when)}</span>` : ""}</div>
        <h2 class="hero-title">${esc(displayTitle(set, unicode))}</h2>
        <div class="hero-artist">${esc(displayArtist(set, unicode))}</div>
        ${
          recent
            ? `<div class="meta-line hero-meta">${recent.stars !== null ? srChip(recent.stars) : ""}${recent.version ? `<span>[${esc(recent.version)}]</span>` : ""}${playMods(recent) ? `<b>${esc(playMods(recent))}</b>` : ""}</div>
              <div class="home-acc num"><b>${pct(recent.accuracy)}</b><span${best ? ' class="up"' : ""}>${
                delta === null ? t("First pass") : best ? t("New best, +{d}", { d: pct(delta) }) : t("{d} to your best", { d: pct(-delta) })
              }</span></div>`
            : ""
        }
        <div class="hero-actions">
          ${recent ? `<button class="btn btn-primary" type="button" data-score="${esc(recent.id)}">${t("Show the score")}</button>` : ""}
          <button class="btn${recent ? "" : " btn-primary"} home-play" type="button" data-play="${si}">${icon("play", "ic-play")}${icon("pause", "ic-pause")}<span>${t("Listen")}</span></button>
          <button class="btn btn-ghost" type="button" data-open="${si}">${t("Open the set")}</button>
        </div>
      </div>
      ${recent && g ? `<button class="home-ring" type="button" data-score="${esc(recent.id)}" aria-label="${t("Show the score")}">${ringHtml({ value: recent.accuracy, label: g.label, color: g.color, mode: recent.mode })}</button>` : ""}
      ${spreadNav(set, mi)}`;
  }

  /** the last seven days as a playfield: a lane a day, a note a play in its star colour (the row of them on
   * top says which is which), the first at the bottom; today's key is pressed */
  private weekHtml(): string {
    const h = historyNow();
    if (!h) void loadHistory().catch(() => {});
    const days = lastDays(7);
    const plays = h?.plays.filter((p) => p.date >= days[0]) ?? [];
    const lanes = days.map((from, i) => plays.filter((p) => p.date >= from && p.date < (days[i + 1] ?? Infinity)).sort((a, b) => a.date - b.date));
    const per = Math.max(1, Math.ceil(Math.max(...lanes.map((l) => l.length)) / LANE_NOTES));
    const name = new Intl.DateTimeFormat(locale, { weekday: "short" });
    const acc = plays.length ? plays.reduce((a, p) => a + p.acc, 0) / plays.length : 0;
    return `
      <span class="wk-head num"><b>${t("This week")}</b>${
        plays.length ? `<span>${tn(plays.length, "{n} play", "{n} plays")}</span><span>${pct(acc)}</span>` : `<span>${h ? t("No plays this week yet.") : t("Reading your plays…")}</span>`
      }</span>
      ${plays.length ? weekScale() : ""}
      <span class="wk-lanes">${lanes
        .map((l, i) => `
        <span class="wk-lane${i === 6 ? " today" : ""}" data-tip="${esc(`${name.format(days[i])}: ${tn(l.length, "{n} play", "{n} plays")}`)}">
          <span class="wk-notes">${chunks(l, per).map(noteHtml).join("")}</span>
          <b><span>${esc(name.format(days[i]).slice(0, 2))}</span></b>
        </span>`)
        .join("")}</span>`;
  }

  /** this session from lazer's replays (plays since the last hour-long pause) */
  private sessionHtml(): string {
    if (!this.liveRead) return "";
    // a session runs over passes and tries alike
    const dates = [...this.live.map((p) => p.date), ...this.tries.map((a) => a.started)].sort((a, b) => b - a).map((date) => ({ date }));
    const start = sessionStart(dates);
    const plays = this.live.filter((p) => p.date >= start - 1);
    const tries = this.tries.filter((a) => a.started >= start - 1);
    const s = summary(plays);
    const week = this.live.length;
    const facts = plays.length
      ? [
          tn(s.plays, "{n} play", "{n} plays"),
          s.time ? t("{time} played", { time: duration(s.time) }) : "",
          s.accuracy === null ? "" : pct(s.accuracy),
          s.bests ? `<b class="up">${tn(s.bests, "{n} new best", "{n} new bests")}</b>` : "",
        ]
      : tries.length
        ? []
        : [week ? tn(week, "No session right now. {n} pass this week.", "No session right now. {n} passes this week.") : t("Pass a map in osu!lazer and your session shows up here.")];
    if (tries.length) facts.push(triesLine(tries));
    const companion = store.prefs.companion;
    return `
      <div class="shelf">
        <div class="shelf-head">
          <h2 class="section-title">${t("This session")}</h2>
          <p class="meta-line num">${facts.filter(Boolean).map((f) => `<span>${f}</span>`).join("")}</p>
          <button class="btn btn-sm btn-ghost" type="button" data-companion>${companion ? t("Companion window is open") : t("Open the companion window")}</button>
          ${plays.length ? pagerHtml() : ""}
        </div>
        ${plays.length ? `<div class="shelf-track">${plays.slice(0, SESSION_SIZE).map(playTile).join("")}</div>` : ""}
      </div>`;
  }

  /** your goals, closest first, each filled as far as you are; nothing without any */
  private goalsHtml(): string {
    const goals = (goalsNow() ?? []).filter((g) => !g.done);
    if (!goals.length) return "";
    const ctx = currentContext();
    const rows = goals
      .map((g) => {
        const now = ctx ? goalNow(g, ctx) : null;
        return { g, now, p: progress(g, now) };
      })
      .sort((a, b) => b.p - a.p)
      .slice(0, 3);
    return `
      <div class="shelf-head"><h2 class="section-title">${t("Your goals")}</h2><button class="btn btn-sm btn-ghost" type="button" data-go="skills">${tn(goals.length, "{n} open", "{n} open")}</button></div>
      <div class="home-goals">${rows
        .map(
          ({ g, now, p }) => `
        <div class="home-goal plate" style="--p:${(p * 100).toFixed(1)}%"><b>${esc(goalTitle(g))}</b><span class="num"><b>${now === null ? "–" : esc(goalValue(g, now))}</b> / ${esc(goalTarget(g))}</span></div>`,
        )
        .join("")}</div>`;
  }

  /** Fumen's collections first, then lazer's and stable's: slices of their covers */
  private collectionsHtml(): string {
    const snap = store.snap!;
    const covers = (maps: Iterable<number>) => {
      const out: string[] = [];
      const seen = new Set<number>();
      for (const mi of maps) {
        const si = snap.maps[mi]?.set;
        if (si === undefined || seen.has(si)) continue;
        seen.add(si);
        const bg = snap.sets[si].bg;
        if (bg) out.push(bg);
        if (out.length === 4) break;
      }
      return out;
    };
    const all = [
      ...fumenCollections().map((c) => {
        const maps = collectionMaps(c);
        return { id: c.id, name: c.name, count: maps.size, covers: covers(maps) };
      }),
      ...snap.collections.map((c) => ({ id: c.id, name: c.name, count: c.maps.length, covers: covers(c.maps) })),
    ]
      .filter((c) => c.count > 0)
      .slice(0, 5);
    if (!all.length) return "";
    return `
      <div class="shelf-head"><h2 class="section-title">${t("Collections")}</h2></div>
      <div class="home-cols">${all
        .map(
          (c) => `
        <button class="home-col" type="button" data-collection="${esc(c.id)}">
          <span class="tl">
            <span class="tl-slices">${c.covers.map((bg) => `<span><img src="${thumbUrl(bg, 360)}" alt="" loading="lazy" decoding="async" /></span>`).join("")}</span>
            <span class="tl-text"><b>${esc(c.name)}</b><span class="num">${tn(c.count, "{n} difficulty", "{n} difficulties")}</span></span>
          </span>
        </button>`,
        )
        .join("")}</div>`;
  }

  private shelfHtml(s: Shelf): string {
    if (!s.sets.length) return "";
    return `
      <section class="section shelf" data-shelf="${s.key}">
        <div class="shelf-head"><h2 class="section-title">${esc(s.title)}</h2>${pagerHtml()}</div>
        <div class="shelf-track">${s.sets.map((si) => setTile(si, { note: s.meta(si) || " " })).join("")}</div>
      </section>`;
  }

  /** a short list; `ranked`: in the order of the number at its end, so with places */
  private listHtml(s: Shelf, ranked: boolean): string {
    if (!s.sets.length) return "";
    const snap = store.snap!;
    const unicode = store.prefs.unicode;
    return `
      <section data-shelf="${s.key}">
        <div class="shelf-head"><h2 class="section-title">${esc(s.title)}</h2></div>
        <div class="home-rows">${s.sets
          .slice(0, LIST_SIZE)
          .map((si, i) => {
            const set = snap.sets[si];
            return `
          <div class="home-row plate card${ranked ? " ranked" : ""}" data-set="${si}" tabindex="0" role="button">
            ${ranked ? `<b class="home-place num">${i + 1}</b>` : ""}
            <div class="thumb">${set.bg ? `<img src="${thumbUrl(set.bg, 160)}" alt="" loading="lazy" decoding="async" />` : ""}<button class="card-play" type="button" tabindex="-1" aria-label="${t("Play")}">${icon("play", "ic-play")}${icon("pause", "ic-pause")}</button></div>
            <div class="home-row-text"><b>${esc(displayTitle(set, unicode))}</b><span>${esc(displayArtist(set, unicode))}</span></div>
            <span class="home-row-meta num">${esc(s.meta(si))}</span>
          </div>`;
          })
          .join("")}</div>
      </section>`;
  }

  /** random sets, a click plays one and goes on with the others */
  private picksHtml(): string {
    if (!this.picks.length) return "";
    return `
      <section class="section">
        <div class="shelf-head"><h2 class="section-title">${t("Quick picks")}</h2><button class="btn btn-sm home-reroll" type="button">${icon("shuffle")}<span>${t("New picks")}</span></button></div>
        <div class="home-picks"></div>
      </section>`;
  }

  private renderPicks(animate = true): void {
    const grid = this.el.querySelector<HTMLElement>(".home-picks");
    if (!grid) return;
    grid.innerHTML = this.picks.map((si) => setTile(si, { small: true })).join("");
    [...grid.children].forEach((n, i) => (n as HTMLElement).style.setProperty("--k", String(i)));
    grid.classList.toggle("turn", animate);
    this.syncPlaying(grid);
  }

  /** the arrows are off where a row ends, and gone when all of it fits */
  private syncPagers(): void {
    this.el.querySelectorAll<HTMLElement>(".shelf-track").forEach((track) => {
      const max = track.scrollWidth - track.clientWidth;
      const pager = track.closest(".shelf")?.querySelector<HTMLElement>(".pager");
      if (!pager) return;
      pager.hidden = max <= 2;
      const [left, right] = pager.querySelectorAll<HTMLButtonElement>(".pager-btn");
      left.disabled = track.scrollLeft <= 2;
      right.disabled = track.scrollLeft >= max - 2;
    });
  }

  private syncPlaying(scope: ParentNode = this.el): void {
    const np = player.now;
    scope.querySelectorAll<HTMLElement>(".playing").forEach((n) => n.classList.remove("playing", "paused"));
    if (!np) return;
    scope.querySelectorAll<HTMLElement>(`.card[data-set="${np.set}"], .home-play[data-play="${np.set}"]`).forEach((n) => {
      n.classList.add("playing");
      n.classList.toggle("paused", !player.playing);
    });
  }

  // ── events ────────────────────────────────────────────────────────────

  private bind(): void {
    const el = this.el;
    el.addEventListener("click", (e) => {
      const t = e.target as Element;
      const pager = t.closest<HTMLButtonElement>(".shelf .pager-btn");
      if (pager) {
        const track = pager.closest(".shelf")!.querySelector<HTMLElement>(".shelf-track")!;
        track.scrollBy({ left: +pager.dataset.dir! * track.clientWidth * 0.85, behavior: "smooth" });
        return;
      }
      if (t.closest(".home-reroll")) {
        this.picks = this.pickSets(this.pool(), true);
        this.renderPicks();
        return;
      }
      const to = t.closest<HTMLElement>("[data-to]");
      if (to) return openSet(store.snap!.maps[+to.dataset.to!].set, +to.dataset.to!);
      const score = t.closest<HTMLElement>("[data-score]");
      if (score) return go({ name: "score", id: score.dataset.score! });
      const play = t.closest<HTMLElement>("[data-play]");
      if (play) {
        const si = +play.dataset.play!;
        if (player.now?.set === si) player.toggle();
        else player.playSet(si);
        return;
      }
      const open = t.closest<HTMLElement>("[data-open]");
      if (open) return openSet(+open.dataset.open!);
      const col = t.closest<HTMLElement>("[data-collection]");
      if (col) return go({ name: "collection", id: col.dataset.collection! });
      const page = t.closest<HTMLElement>("[data-go]");
      if (page) return go({ name: page.dataset.go as "skills" | "history" });
      if (t.closest("[data-companion]")) {
        const on = !store.prefs.companion;
        setPrefs({ companion: on });
        void (on ? api.openCompanion() : api.closeCompanion()).catch(() => {});
        return;
      }
      const tile = t.closest<HTMLElement>(".home-picks .card[data-set]");
      if (tile) {
        player.playSet(+tile.dataset.set!, undefined, this.picks);
        return;
      }
      const card = t.closest<HTMLElement>(".card[data-set]");
      if (!card) return;
      const si = +card.dataset.set!;
      if (t.closest(".card-play")) {
        const shelf = card.closest<HTMLElement>("[data-shelf]")?.dataset.shelf;
        player.playSet(si, undefined, shelf ? this.lists.get(shelf) : undefined);
        return;
      }
      openSet(si);
    });

    el.addEventListener("keydown", (e) => {
      const card = (e.target as HTMLElement).closest<HTMLElement>(".card");
      if (!card || e.target !== card || e.key !== "Enter") return;
      e.preventDefault();
      card.click();
    });

    el.addEventListener("contextmenu", (e) => {
      const item = (e.target as Element).closest<HTMLElement>(".card[data-set], .hero-text[data-set]");
      if (!item) return;
      e.preventDefault();
      setMenu({ x: e.clientX, y: e.clientY }, +item.dataset.set!, undefined, { onSearch: (q) => events.emit("search", q) });
    });

    el.addEventListener("scroll", (e) => {
      const t = e.target as HTMLElement;
      if (t.classList?.contains("shelf-track")) this.syncPagers();
    }, true);

    new ResizeObserver(() => this.syncPagers()).observe(el);

    el.addEventListener("load", (e) => (e.target as HTMLElement).classList?.add("loaded"), true);
    el.addEventListener("error", (e) => {
      const img = e.target as HTMLElement;
      if (img.tagName === "IMG") img.parentElement?.classList.add("img-missing");
    }, true);
  }

  shown(): void {
    // the app may have stayed open since the morning
    if (this.hello && greeting(new Date().getHours())[0] !== this.hello) return this.render();
    this.syncPagers();
    this.renderTile("last");
    this.renderTile("week");
    this.renderTile("session");
    this.syncPlaying();
  }

  destroy(): void {
    this.offs.forEach((f) => f());
    this.el.remove();
  }
}

const pagerHtml = (): string => `
  <div class="pager">
    <button class="pager-btn" type="button" data-dir="-1" aria-label="${t("Scroll left")}">${icon("chevron-left")}</button>
    <button class="pager-btn" type="button" data-dir="1" aria-label="${t("Scroll right")}">${icon("chevron-right")}</button>
  </div>`;

/** the starts of the last `n` days, today's last */
function lastDays(n: number): number[] {
  return Array.from({ length: n }, (_, i) => {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    d.setDate(d.getDate() - (n - 1 - i));
    return d.getTime();
  });
}

const chunks = <T>(list: readonly T[], size: number): T[][] => Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, (i + 1) * size));

const note = (sr: number, tip = ""): string => `<i${sr >= 7.7 ? ' class="deep"' : ""} style="--c:${srColor(sr)}"${tip ? ` data-tip="${esc(tip)}"` : ""}></i>`;

/** a note of the week in the star colour of its play, or of its plays' middle; its tip says which map it was */
function noteHtml(plays: readonly Play[]): string {
  const all = plays.map((p) => playTarget(p)).map(({ map, online }) => map?.sr ?? online?.sr ?? 0).filter((sr) => sr > 0);
  if (!all.length) return note(0);
  const sr = all.reduce((a, b) => a + b, 0) / all.length;
  return note(sr, plays.length > 1 ? `${tn(plays.length, "{n} play", "{n} plays")}\n${t("{stars}★ on average", { stars: stars(sr) })}` : `${playName(plays[0])}\n${stars(sr)}★`);
}

/** "Title [Difficulty]" of the map a play was on */
function playName(p: Play): string {
  const { map, online } = playTarget(p);
  const unicode = store.prefs.unicode;
  const title = map ? displayTitle(store.snap!.sets[map.set], unicode) : (unicode && online?.titleUnicode) || online?.title;
  return `${title ?? ""} [${map?.version ?? online?.version ?? ""}]`;
}

/** a note for each star, from easy to hard: what the colours of the week's notes are */
const weekScale = (): string => `<span class="wk-scale num" data-tip="${t("The colour of a note is the map's star rating")}"><b>1★</b>${[1, 2, 3, 4, 5, 6, 7, 8].map((sr) => note(sr)).join("")}<b>8★</b></span>`;

/** "12 tries: 4 passed, 5 failed, 3 left early" */
function triesLine(tries: readonly Attempt[]): string {
  const n = (o: Attempt["outcome"]) => tries.filter((a) => a.outcome === o).length;
  const parts = [
    n("pass") && tn(n("pass"), "{n} passed", "{n} passed"),
    n("fail") && tn(n("fail"), "{n} failed", "{n} failed"),
    n("quit") + n("retry") && tn(n("quit") + n("retry"), "{n} left early", "{n} left early"),
  ].filter(Boolean);
  return `${tn(tries.length, "{n} try", "{n} tries")}: ${parts.join(", ")}`;
}
