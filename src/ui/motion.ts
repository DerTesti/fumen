/* motion.ts — what moves when a page opens: its parts come in from the right in a wave across the
 * window, bars fill, the week's notes fall, big numbers count up; and a button lights up when it's
 * clicked. Once and in about a second. The skills' graph stands still. "Reduce motion" leaves it all
 * out, and so does Linux, where the layers it takes are slow (soft-art.ts).
 *
 * Home is put together out of its parts (HOME): the cover shoots in from the right, the week drops along
 * the slant and its notes land in it, the words come from the left one after the other, the ring rolls in,
 * and the cards are dealt from the right.
 *
 * When a part moves depends on where it stands, not on which element it is. So a page that draws
 * itself again while it's coming in goes on where it was.
 *
 * What stands further down waits unseen (.unseen) and comes in when you scroll to it, once: back up
 * and down again it's just there, and so is what a page draws again where you've already been. */
import { locale } from "../lib/i18n";
import { reduceMotion } from "./controls";
import { softArtByHand } from "./soft-art";

const OUT = "cubic-bezier(.16, 1, .3, 1)";

/** the blocks the pages are made of; none of them stands inside another */
const PARTS = [
  ".view-title", ".view-sub", ".view-tools", ".hist-side", ".figure", ".parts > div", ".care-leg",
  ".section-title", ".shelf-head > .meta-line", ".hist-day", ".hero-text > *", ".home-hello",
  ".card", ".home-col", ".home-row", ".home-goal", ".lrow-set", ".prow:not(.hrow-head)", ".crow", ".wk-sit-head", ".wk-day",
  ".skill", ".goal", ".pool-card", ".pslot", ".match-row", ".mg-row", ".br-set", ".diff", ".setting-row",
].join(", ");

interface Way {
  of: string;
  frames: Keyframe[] | ((el: HTMLElement) => Keyframe[]);
  /** when it's scrolled to, if that's another way */
  later?: Keyframe[];
  ms: number;
  easing?: string;
  /** ms on top of when its place is due */
  wait?: (el: HTMLElement) => number;
  /** ms after the page is there, instead of when its place is due; `y`: where it stands down the window (0 to 1) */
  at?: (el: HTMLElement, x: number, y: number) => number;
  /** with `at`: right behind the edge when the page is cut free (unveil.ts), not after it */
  edge?: boolean;
  /** moves it by itself, `wait` ms from now (below 0: it should have begun) */
  draw?: (el: HTMLElement, wait: number) => void;
}

const fromRight = (far: number): Keyframe[] => [{ opacity: 0, translate: `${far}px 0` }, { opacity: 1, translate: "0 0" }];
const fromLeft = (far: number): Keyframe[] => fromRight(-far);
const wipe = (room: number): Keyframe[] => [{ clipPath: `inset(${-room}px 100% ${-room}px ${-room}px)` }, { clipPath: `inset(${-room}px)` }];
const nth = (el: Element): number => (el.parentElement ? [...el.parentElement.children].indexOf(el) : 0);

/** what Home moves in a way of its own */
const HOME_TITLES = ".home-view .section-title, .home-view .shelf-head > *";
const HOME_CARDS = ".home-view .shelf-track > .card, .home-picks > .card";
const HOME_PARTS = `.home-hello, .home-stage .hero-text > *, ${HOME_TITLES}, ${HOME_CARDS}`;

/** what stands lower down Home than its first row comes a little later */
const lower = (y: number): number => Math.max(0, y - 0.65) * 500;
const HOME: Way[] = [
  { of: ".wk-lanes", frames: [], ms: 0, at: () => 0, draw: rain },
  { of: ".home-stage .hero-art", frames: () => [{ translate: `${innerWidth * 0.27}px 0` }, { translate: "0 0" }], ms: 520, at: () => 0, edge: true },
  { of: ".home-stage > .wk", frames: (el) => [{ translate: `${el.offsetHeight * 0.22}px ${el.offsetHeight * -1.1}px` }, { translate: "0 0" }], ms: 500, at: () => 30, edge: true },
  { of: ".home-stage .hero-spread", frames: wipe(0), ms: 650, easing: "cubic-bezier(.45, 0, .15, 1)", at: () => 40 },
  { of: ".home-hello", frames: fromLeft(100), ms: 420, at: () => 50 },
  { of: ".home-stage .hero-text > *", frames: fromLeft(100), ms: 420, at: (el) => 100 + nth(el) * 48 },
  { of: ".home-ring", frames: [{ scale: 0 }, { scale: 1 }], ms: 420, easing: "cubic-bezier(.3, 1.45, .55, 1)", at: () => 260 },
  { of: ".home-ring", frames: [{ rotate: "-137deg" }, { rotate: "0deg" }], ms: 520, at: () => 260 },
  { of: HOME_TITLES, frames: fromRight(80), ms: 400, at: (_, __, y) => 100 + lower(y) },
  { of: HOME_CARDS, frames: [{ opacity: 0, translate: "280px 0" }, { opacity: 1, offset: 0.6 }, { translate: "0 0" }], later: fromRight(70), ms: 480, at: (_, x, y) => 180 + x * 320 + lower(y) },
];

const WAYS: Way[] = [
  ...HOME,
  { of: `:is(${PARTS}):not(${HOME_PARTS})`, frames: fromRight(30), later: fromRight(70), ms: 430 },
  // what a whole is made of, a year of days: from left to right
  { of: ".edge, .hero:not(.home-stage) > .hero-spread", frames: wipe(0), ms: 850, wait: () => 60 },
  { of: ".heat-grid", frames: wipe(4), ms: 900 },
  // the skill bars and the goals fill up (--fill in skills.css and home.css)
  { of: ".skill-top, .home-goal", frames: [{ "--fill": 0 }, { "--fill": 1 }], ms: 850, wait: () => 110 },
  { of: ".goal-bar > *", frames: [{ scale: "0 1" }, { scale: "1 1" }], ms: 850, wait: () => 160 },
  // bars that stand: a pool's stars, the pulse by day
  { of: ".pc-bar > i, .hr-day-avg", frames: [{ scale: "1 0", transformOrigin: "50% 100%" }, { scale: "1 1", transformOrigin: "50% 100%" }], ms: 650, easing: "var(--ease-bounce)" },
  { of: ".wk-block", frames: [{ scale: "0 1", transformOrigin: "0 50%" }, { scale: "1 1", transformOrigin: "0 50%" }], ms: 600, wait: () => 140 },
];

/** big numbers that count up */
const NUMBERS = ".figure-v, .skill-value, .parts dd, .home-acc b, .res-figures dd, .care-leg > b";

/** ms from the window's top left corner to its bottom right */
const ACROSS = 210;
const DOWN = 260;
/** ms until everything has come in */
const LIFE = 1300;
/** ms a page that's still loading is watched for what it loads */
const PATIENCE = 60_000;

interface Arrival {
  at: number;
  /** what has moved, by way, so nothing moves twice */
  moved: Map<Way | "number", WeakSet<Element>>;
  /** ms after `at` when Home had the first of what moves that way: the last play is read a moment later */
  begun: Map<Way, number>;
  /** there's a placeholder where the page's content will be */
  waiting: boolean;
  watch: MutationObserver;
  end: number;
  /** ms until what stands there across the window (0 to 1) is due */
  across: (x: number) => number;
  /** ms until everything has come in */
  life: number;
}

const arrivals = new WeakMap<HTMLElement, Arrival>();

const loading = (root: HTMLElement): boolean => !!root.querySelector(".skeleton");

/** Lets a page's parts come in (or a list's that was just swapped). What it's still loading comes in
 * when it's there. False when nothing may move. `across`: when what stands there across the window (0 to 1)
 * is due, if not in the usual wave. */
export function arrive(root: HTMLElement, across?: (x: number) => number): boolean {
  return start(root, new Map(), across);
}

/** The same for what's new in it only: a page that drew a part of itself again for something you picked. */
export function arriveRest(root: HTMLElement): boolean {
  return start(root, arrivals.get(root)?.moved ?? new Map());
}

function start(root: HTMLElement, moved: Arrival["moved"], across = (x: number): number => x * ACROSS): boolean {
  const still = reduceMotion() || softArtByHand || document.hidden;
  if (still || !moved.size) root.querySelectorAll<HTMLElement>(".unseen").forEach(show);
  if (still) return false;
  stop(root);
  for (const s of [root.closest(SCROLLERS), ...root.querySelectorAll(SCROLLERS)]) if (s) seen.set(s, s.scrollTop + s.clientHeight);
  follow(root.closest<HTMLElement>(".view") ?? root);
  const a: Arrival = { at: performance.now(), moved, begun: new Map(), waiting: loading(root), watch: new MutationObserver(() => again(root, a)), end: 0, across, life: LIFE + Math.max(across(0), across(1)) - ACROSS };
  arrivals.set(root, a);
  move(root, a);
  a.watch.observe(root, { childList: true, subtree: true });
  a.end = window.setTimeout(() => stop(root), a.waiting ? PATIENCE : a.life);
  return true;
}

function stop(root: HTMLElement): void {
  const a = arrivals.get(root);
  if (!a) return;
  a.watch.disconnect();
  clearTimeout(a.end);
}

/** The page drew something while it's coming in, or what it was loading is there. */
function again(root: HTMLElement, a: Arrival): void {
  if (a.waiting && !loading(root)) {
    a.waiting = false;
    a.at = performance.now();
    a.begun.clear();
    clearTimeout(a.end);
    a.end = window.setTimeout(() => stop(root), a.life);
  }
  if (performance.now() - a.at < a.life) move(root, a);
}

function move(root: HTMLElement, a: Arrival): void {
  const box = (root.closest(".view") ?? root).getBoundingClientRect();
  const since = performance.now() - a.at;
  const fresh = (key: Way | "number", of: string): HTMLElement[] => {
    let done = a.moved.get(key);
    if (!done) a.moved.set(key, (done = new WeakSet()));
    return [...root.querySelectorAll<HTMLElement>(of)].filter((el) => !done.has(el) && done.add(el));
  };
  // (in the usual wave they all start at once)
  const wave = a.across(1) === ACROSS;
  // every place is read before anything moves
  const plan: { el: HTMLElement; way: Way; delay: number }[] = [];
  const further: [HTMLElement, Way][] = [];
  const unseen = unseenNow();
  for (const way of WAYS)
    for (const el of fresh(way, way.of)) {
      const r = el.getBoundingClientRect();
      if (!r.width && !r.height) continue;
      if (unseen(el, r)) {
        further.push([el, way]);
        continue;
      }
      if (r.bottom < box.top || r.top > box.bottom) continue;
      const x = Math.max(0, Math.min(1, (r.left - box.left) / box.width));
      const y = Math.max(0, Math.min(1, (r.top - box.top) / box.height));
      if (way.at && !a.begun.has(way)) a.begun.set(way, since > 20 ? since : 0);
      const due = !way.at ? a.across(x) + y * DOWN : (wave ? 0 : a.across(way.edge ? x : 0)) + way.at(el, x, y);
      plan.push({ el, way, delay: due + (way.wait?.(el) ?? 0) });
    }
  countUp(fresh("number", NUMBERS), (el) => (since > 20 ? since : 0) - (wave ? 0 : a.across((el.getBoundingClientRect().left - box.left) / box.width)));
  for (const { el, way, delay } of plan) {
    const gone = since - (a.begun.get(way) ?? 0);
    if (way.draw) {
      way.draw(el, delay - (gone > 20 ? gone : 0));
      continue;
    }
    const run = play(el, way, way.frames, delay);
    if (gone > 20) run.currentTime = gone;
  }
  for (const [el, way] of further) hold(el, way);
}

function play(el: HTMLElement, way: Way, frames: Way["frames"], delay: number): Animation {
  const easing = way.easing?.startsWith("var(") ? getComputedStyle(el).getPropertyValue(way.easing.slice(4, -1)).trim() || OUT : (way.easing ?? OUT);
  return el.animate(typeof frames === "function" ? frames(el) : frames, { duration: way.ms, delay, easing, fill: "backwards" });
}

// ── the week's notes ──────────────────────────────────────────────────────

/** ms: a note's way down its lane, and how long it's lit where it lands */
const FALL = 250;
const GLOW = 220;
/** px it falls */
const HIGH = 340;

/** The notes of Home's week fall into their lanes, a row at a time and each day a little after the one before,
 * faster and faster as things do. One canvas draws them all until they're down: near a hundred elements that
 * move by themselves are as many layers, and it stutters. */
function rain(lanes: HTMLElement, wait: number): void {
  const notes = [...lanes.querySelectorAll<HTMLElement>(".wk-notes > i")].map((el) => {
    const lane = el.closest<HTMLElement>(".wk-lane")!;
    return { el, lane, color: getComputedStyle(el).backgroundColor, deep: el.classList.contains("deep"), down: 270 + nth(el) * 55 + nth(lane) * 22, x: 0, y: 0, w: 0, h: 0 };
  });
  const canvas = document.createElement("canvas");
  const g = canvas.getContext("2d");
  if (!notes.length || !g) return;
  // (from the start, or it takes room from the lanes that are measured)
  canvas.style.position = "absolute";
  lanes.append(canvas);
  lanes.classList.add("raining");
  let width = 0;
  let height = 0;
  /** where the notes stand; the week gets its width only once the page has its own */
  const measure = (): void => {
    width = lanes.offsetWidth;
    height = lanes.querySelector<HTMLElement>(".wk-notes")!.offsetHeight;
    for (const n of notes) [n.x, n.y, n.w, n.h] = [n.lane.offsetLeft - lanes.offsetLeft + n.el.offsetLeft, n.el.offsetTop, n.el.offsetWidth, n.el.offsetHeight];
    const dpr = devicePixelRatio || 1;
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    canvas.style.cssText = `position:absolute;left:${lanes.offsetLeft}px;top:${lanes.offsetTop}px;width:${width}px;height:${height}px;pointer-events:none`;
    g.scale(dpr, dpr);
  };
  const begin = performance.now() + wait;
  const end = Math.max(...notes.map((n) => n.down)) + GLOW;
  const frame = (): void => {
    const t = performance.now() - begin;
    if (t >= end || !canvas.isConnected) {
      canvas.remove();
      lanes.classList.remove("raining");
      return;
    }
    if (lanes.offsetWidth !== width) measure();
    g.clearRect(0, 0, width, height);
    for (const n of notes) {
      const u = (t - n.down) / FALL + 1;
      if (u <= 0) continue;
      const y = u < 1 ? n.y - HIGH * (1 - u ** 1.6) : n.y;
      if (y + n.h < 0) continue;
      g.globalAlpha = Math.min(1, u * 2.4);
      g.fillStyle = n.color;
      g.beginPath();
      g.roundRect(n.x, y, n.w, n.h, 1.5);
      g.fill();
      if (n.deep) {
        g.strokeStyle = "rgb(255 255 255 / .5)";
        g.strokeRect(n.x + 0.5, y + 0.5, n.w - 1, n.h - 1);
      }
      const lit = u < 1 ? 0 : 1 - (t - n.down) / GLOW;
      if (lit <= 0) continue;
      g.globalAlpha = 0.95 * lit;
      g.fillStyle = "#fff";
      g.fill();
    }
    requestAnimationFrame(frame);
  };
  frame();
}

// ── further down ──────────────────────────────────────────────────────────

/** what a page scrolls in */
const SCROLLERS = ".lib-scroll, .view";
/** ms from the left to the right of what's scrolled to at once, a row of sets */
const ROW = 150;

/** what waits to be scrolled to, and how it comes in then */
const waiting = new WeakMap<Element, Way[]>();
/** how far down you've been, in px of what scrolls */
const seen = new WeakMap<Element, number>();

/** Tells what hasn't been on screen: it's further down than you've been, or a shelf goes on there. */
function unseenNow(): (el: Element, r: DOMRect) => boolean {
  const edges = new Map<Element, { bottom: number; right: number }>();
  return (el, r) => {
    const scroller = el.closest(SCROLLERS);
    if (!scroller) return false;
    let edge = edges.get(scroller);
    if (!edge) {
      const box = scroller.getBoundingClientRect();
      edge = { bottom: box.top - scroller.scrollTop + (seen.get(scroller) ?? scroller.scrollTop + scroller.clientHeight), right: box.right };
      edges.set(scroller, edge);
    }
    return r.top >= edge.bottom || r.left >= edge.right;
  };
}

function hold(el: HTMLElement, way: Way): void {
  const ways = waiting.get(el);
  // (a list's row that's used again has lost the class)
  if (ways && el.classList.contains("unseen")) return void (ways.includes(way) || ways.push(way));
  waiting.set(el, [way]);
  el.classList.add("unseen");
  reached.observe(el);
}

function show(el: HTMLElement): void {
  waiting.delete(el);
  reached.unobserve(el);
  el.classList.remove("unseen");
}

/** scrolled to */
const reached = new IntersectionObserver((entries) => {
  const due = entries.filter((e) => e.isIntersecting && waiting.has(e.target));
  // more than a row at once (a jump far down): from top to bottom, as when a page opens
  const top = Math.min(...due.map((e) => e.boundingClientRect.top));
  for (const { target, boundingClientRect: r } of due) {
    const el = target as HTMLElement;
    const ways = waiting.get(el)!;
    show(el);
    const scroller = el.closest(SCROLLERS);
    if (scroller) seen.set(scroller, Math.max(seen.get(scroller) ?? 0, r.bottom - scroller.getBoundingClientRect().top + scroller.scrollTop));
    if (reduceMotion()) continue;
    const delay = Math.max(0, Math.min(1, r.left / innerWidth)) * ROW + ((r.top - top) / innerHeight) * DOWN;
    for (const way of ways) play(el, way, way.later ?? way.frames, delay + (way.wait?.(el) ?? 0));
  }
});

/** the page that's open, for what it draws later on: a long list's next rows, more of a search */
let page: HTMLElement | null = null;
const drawn = new MutationObserver((records) => {
  if (reduceMotion()) return;
  const nodes = records.flatMap((r) => [...r.addedNodes]).filter((n): n is HTMLElement => n instanceof HTMLElement && n.isConnected);
  if (!nodes.length) return;
  const unseen = unseenNow();
  const further: [HTMLElement, Way][] = [];
  for (const way of WAYS)
    for (const n of nodes)
      for (const el of n.matches(way.of) ? [n, ...n.querySelectorAll<HTMLElement>(way.of)] : n.querySelectorAll<HTMLElement>(way.of)) {
        const r = el.getBoundingClientRect();
        if ((r.width || r.height) && unseen(el, r)) further.push([el, way]);
      }
  for (const [el, way] of further) hold(el, way);
});

function follow(view: HTMLElement): void {
  if (page === view) return;
  drawn.disconnect();
  drawn.observe(view, { childList: true, subtree: true });
  page = view;
}

// ── numbers ───────────────────────────────────────────────────────────────

/** a number as the app writes it (1,583 or 96.71, in the language's marks) */
const NUMBER = /\d(?:[\d.,\s]*\d)?/;
const MARK = (1.5).toLocaleString(locale).charAt(1);
const COUNT = 800;

interface Count {
  el: HTMLElement;
  text: string;
  /** where the number stands in the text */
  from: number;
  length: number;
  to: number;
  write: Intl.NumberFormat;
  /** ms it has been counting for already, below 0 until it starts */
  since: number;
  begin?: number;
}

const counts = new Map<Text, Count>();
let raf = 0;

function countUp(els: HTMLElement[], since: (el: HTMLElement) => number): void {
  const wide: [HTMLElement, number][] = [];
  const begun = els.map(since);
  for (const [i, el] of els.entries()) {
    const node = [...el.childNodes].find((n): n is Text => n instanceof Text && NUMBER.test(n.data));
    if (!node || counts.has(node) || !el.offsetWidth) continue;
    const m = NUMBER.exec(node.data)!;
    const mark = m[0].lastIndexOf(MARK);
    const places = mark < 0 ? 0 : m[0].length - mark - 1;
    const to = Number(mark < 0 ? m[0].replace(/\D/g, "") : `${m[0].slice(0, mark).replace(/\D/g, "")}.${m[0].slice(mark + 1)}`);
    if (!(to > 1)) continue;
    const write = new Intl.NumberFormat(locale, { minimumFractionDigits: places, maximumFractionDigits: places });
    // written the way the app does, or it's something else (a time, a version): left alone
    if (write.format(to).replace(/\s/g, " ") !== m[0].replace(/\s/g, " ")) continue;
    counts.set(node, { el, text: node.data, from: m.index, length: m[0].length, to, write, since: begun[i] });
    wide.push([el, el.offsetWidth]);
  }
  // as wide as at the end from the start, so nothing beside it moves
  for (const [el, w] of wide) el.style.minWidth = `${w}px`;
  if (counts.size && !raf) raf = requestAnimationFrame(count);
}

function count(now: number): void {
  raf = 0;
  for (const [node, c] of counts) {
    c.begin ??= now - c.since;
    const p = Math.max(0, Math.min(1, (now - c.begin) / COUNT));
    if (p === 1 || !node.isConnected) {
      node.data = c.text;
      c.el.style.minWidth = "";
      counts.delete(node);
    } else node.data = c.text.slice(0, c.from) + c.write.format(c.to * (1 - (1 - p) ** 4)) + c.text.slice(c.from + c.length);
  }
  if (counts.size) raf = requestAnimationFrame(count);
}

// ── clicks ────────────────────────────────────────────────────────────────

/** what stands on a slanted plate of its own (its ::before) */
const PLATES = ".btn, .icon-btn, .chip-toggle, button.cs, .pager-btn, .pb-btn, .pb-play, .side-play, .nav-item, button.plate";

/** A click lights the plate up for a moment. */
export function initClickLight(): void {
  document.addEventListener("click", (e) => {
    const el = (e.target as Element).closest?.<HTMLElement>(PLATES);
    if (!el || reduceMotion()) return;
    el.animate([{ backgroundColor: "rgb(255 255 255 / .75)" }, {}], { duration: 420, easing: "ease-out", pseudoElement: "::before" });
  });
}
