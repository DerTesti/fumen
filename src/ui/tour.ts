/* tour.ts — a page explains itself: the window goes dark but for one thing, and a card beside it says in a
 * sentence or two what that is, one thing after another. What there is to say and when it's said is in
 * views/tours.ts.
 *
 * The light and the card glide from one thing to the next, and they stay with it when the page moves under
 * them: it scrolls there, a picture comes in, the window gets another size. Nothing behind them takes a click
 * or a key meanwhile; only the window can still be moved, minimised and closed. */
import { t } from "../lib/i18n";
import { closeAnimated, reduceMotion } from "./controls";
import { softArtByHand } from "./soft-art";

export interface Step {
  /** what stands in the light, all of them together; without any of them on the page the step is left out */
  at: string[];
  title: string;
  text: string;
}

/** gone through, skipped, or something else came up: another page, a dialog, a map that started in osu! */
export type TourEnd = "done" | "skipped" | "left";

export interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** px around what stands in the light, and from there to the card */
const AROUND = 8;
const GAP = 16;
/** px the card and the light keep from the window's edges */
const EDGE = 14;
const RIM = 4;
/** ms in which the light goes most of its way; the card comes a little after it */
const LIGHT = 80;
const CARD = 115;
/** ms something may be gone from the page (it's drawn again) before the tour goes on without it */
const GONE = 600;

const OUT = "cubic-bezier(.16, 1, .3, 1)";
/** what a page scrolls in */
const SCROLLERS = ".lib-scroll, .view";

/** Where a card of `w` × `h` stands in a window of `W` × `H`: under what's in the light, else over it, else at one
 * of its sides; something tall has it at its side first. Over its lower right corner when it fills the window. */
export function placeCard(light: Box, w: number, h: number, W: number, H: number): { x: number; y: number } {
  const right = light.left + light.width;
  const bottom = light.top + light.height;
  const inX = (x: number): number => Math.max(EDGE, Math.min(W - EDGE - w, x));
  const inY = (y: number): number => Math.max(EDGE, Math.min(H - EDGE - h, y));
  const x = inX(light.left + (light.width - w) / 2);
  const y = inY(light.top + (light.height - h) / 2);
  const across = [{ x, y: bottom + GAP }, { x, y: light.top - GAP - h }];
  const beside = [{ x: right + GAP, y }, { x: light.left - GAP - w, y }];
  const fits = (p: { x: number; y: number }): boolean => p.x === inX(p.x) && p.y === inY(p.y);
  return (light.height > light.width ? [...beside, ...across] : [...across, ...beside]).find(fits) ?? { x: inX(right - GAP - w), y: inY(bottom - GAP - h) };
}

/** Something else has the window: a dialog, the fullscreen player, the block page. */
export const taken = (): boolean => [...document.body.children].some((c) => c.matches(".modal-backdrop, .fumen-block, .fs"));

/** The first of `sel` that's in view, else the first on the page. Pages in the background have none. */
export function onPage(sel: string): HTMLElement | null {
  const all = [...document.querySelectorAll<HTMLElement>(sel)].filter((el) => el.getClientRects().length);
  if (all.length < 2) return all[0] ?? null;
  // a long list's rows don't stand in the order they're written in (ui/virtual.ts)
  const seen = all
    .map((el) => ({ el, r: el.getBoundingClientRect(), box: el.closest(SCROLLERS)?.getBoundingClientRect() }))
    .filter(({ r, box }) => !box || (r.top >= box.top - 1 && r.bottom <= box.bottom + 1))
    .sort((a, b) => Math.round(a.r.top - b.r.top) || a.r.left - b.r.left);
  return seen[0]?.el ?? all[0];
}

const find = (s: Step): HTMLElement[] => s.at.map(onPage).filter((el): el is HTMLElement => !!el);

/** what the light covers: all of `els`, as far as their page shows them */
function around(els: readonly HTMLElement[]): Box {
  let left = Infinity;
  let top = Infinity;
  let right = -Infinity;
  let bottom = -Infinity;
  for (const el of els) {
    const r = el.getBoundingClientRect();
    left = Math.min(left, r.left);
    top = Math.min(top, r.top);
    right = Math.max(right, r.right);
    bottom = Math.max(bottom, r.bottom);
  }
  const page = els[0].closest(SCROLLERS)?.getBoundingClientRect();
  left = Math.max(RIM, left - AROUND);
  top = Math.max(RIM, page?.top ?? 0, top - AROUND);
  right = Math.min(innerWidth - RIM, right + AROUND);
  bottom = Math.min(innerHeight - RIM, page?.bottom ?? Infinity, bottom + AROUND);
  return { left, top, width: Math.max(0, right - left), height: Math.max(0, bottom - top) };
}

/** Scrolls the page until all of `els` is in view with the light around it, in the middle; what's taller than
 * the page from its top. */
function bring(els: readonly HTMLElement[], still: boolean): void {
  const page = els[0]?.closest(SCROLLERS);
  if (!page) return;
  const box = page.getBoundingClientRect();
  const rects = els.map((el) => el.getBoundingClientRect());
  const top = Math.min(...rects.map((r) => r.top));
  const bottom = Math.max(...rects.map((r) => r.bottom));
  // the song's bars may stand over its end
  const free = box.height - (parseFloat(getComputedStyle(page).scrollPaddingBottom) || 0);
  if (top >= box.top + AROUND && bottom <= box.top + free - AROUND) return;
  const above = Math.max(24, (free - (bottom - top)) / 2);
  page.scrollTo({ top: page.scrollTop + top - box.top - above, behavior: still ? "instant" : "smooth" });
}

/** Shows `all` one after another, without what isn't on the page. Returns how to end it from outside ("left"),
 * null when the page has nothing of it. */
export function showTour(all: readonly Step[], ended: (how: TourEnd) => void): (() => void) | null {
  const steps = all.filter((s) => find(s).length);
  if (!steps.length) return null;
  const still = reduceMotion() || softArtByHand;

  const el = document.createElement("div");
  el.className = "tour";
  el.innerHTML = `
    <div class="tour-light"></div>
    <div class="tour-catch is-bar" data-tauri-drag-region></div>
    <div class="tour-catch"></div>
    <div class="tour-card" role="dialog" aria-modal="true" aria-labelledby="tour-title">
      <div class="tour-said" aria-live="polite">
        <div class="tour-head"><h2 id="tour-title"></h2><span class="tour-ticks" role="img"></span></div>
        <p></p>
      </div>
      <div class="tour-acts">
        <button class="btn btn-ghost" type="button" data-act="skip">${t("Skip")}</button>
        <button class="btn" type="button" data-act="back">${t("Back")}</button>
        <button class="btn btn-primary" type="button" data-act="next"></button>
      </div>
    </div>`;
  const $ = <T extends HTMLElement>(sel: string): T => el.querySelector<T>(sel)!;
  const lightEl = $(".tour-light");
  const card = $(".tour-card");
  const [skip, back, next] = ["skip", "back", "next"].map((a) => $<HTMLButtonElement>(`[data-act="${a}"]`));

  let at = 0;
  let els: HTMLElement[] = [];
  /** the whole window: from there the light closes in on the first thing, and it opens up again at the end */
  const whole = (): Box => ({ left: -20, top: -20, width: innerWidth + 40, height: innerHeight + 40 });
  let light = whole();
  let goal = light;
  let pos: { x: number; y: number } | null = null;
  let over = false;
  let last = 0;
  let gone = 0;

  const view = document.querySelector(".view:not([hidden])");
  const page = view?.querySelector(".lib-scroll") ?? view;
  const from = page?.scrollTop ?? 0;

  const show = (to: number): void => {
    const way = to < at ? -1 : 1;
    at = to;
    gone = 0;
    els = find(steps[at]);
    const final = at === steps.length - 1;
    $("h2").textContent = steps[at].title;
    $("p").textContent = steps[at].text;
    const ticks = $(".tour-ticks");
    ticks.innerHTML = steps.length > 1 ? steps.map((_, i) => `<i${i <= at ? ' class="on"' : ""}></i>`).join("") : "";
    ticks.setAttribute("aria-label", t("{n} of {total}", { n: at + 1, total: steps.length }));
    skip.hidden = final;
    back.hidden = at === 0;
    next.textContent = final ? t("Done") : t("Continue");
    bring(els, still);
    if (!still) $(".tour-said").animate([{ opacity: 0, translate: `${way * 16}px 0` }, { opacity: 1, translate: "0 0" }], { duration: 300, easing: OUT });
    next.focus({ preventScroll: true });
  };

  const step = (by: 1 | -1): void => {
    if (over) return;
    if (at + by >= steps.length) end("done");
    else if (at + by >= 0) show(at + by);
  };

  const end = (how: TourEnd): void => {
    if (over) return;
    over = true;
    document.removeEventListener("keydown", onKey, true);
    // back to where the page was; another page has come up when it's left
    if (how !== "left") page?.scrollTo({ top: from, behavior: still ? "instant" : "smooth" });
    closeAnimated(el);
    ended(how);
  };

  const frame = (now: number): void => {
    if (!el.isConnected) return;
    requestAnimationFrame(frame);
    const dt = last ? Math.min(64, now - last) : 16;
    last = now;
    if (!over && taken()) end("left");
    if (over) goal = whole();
    else {
      if (els.some((x) => !x.getClientRects().length)) els = find(steps[at]);
      if (els.length) {
        gone = 0;
        goal = around(els);
      } else if ((gone += dt) > GONE) return step(1);
    }
    const w = card.offsetWidth;
    const h = card.offsetHeight;
    const near = (a: number, b: number, ms: number): number => (still || Math.abs(b - a) < 0.3 ? b : a + (b - a) * (1 - Math.exp(-dt / ms)));
    light = { left: near(light.left, goal.left, LIGHT), top: near(light.top, goal.top, LIGHT), width: near(light.width, goal.width, LIGHT), height: near(light.height, goal.height, LIGHT) };
    lightEl.style.cssText = `translate:${light.left}px ${light.top}px;width:${light.width}px;height:${light.height}px`;
    if (over) return;
    const to = placeCard(goal, w, h, innerWidth, innerHeight);
    pos = pos ? { x: near(pos.x, to.x, CARD), y: near(pos.y, to.y, CARD) } : to;
    card.style.translate = `${pos.x}px ${pos.y}px`;
  };

  const onKey = (e: KeyboardEvent): void => {
    if (taken()) return;
    // the page behind gets none of it: letters would go to its search, the space bar to the player
    e.stopPropagation();
    const inside = card.contains(document.activeElement);
    const buttons = [skip, back, next].filter((b) => !b.hidden);
    if (e.key === "Tab") {
      const n = buttons.indexOf(document.activeElement as HTMLButtonElement) + (e.shiftKey ? -1 : 1);
      buttons.at(n % buttons.length)!.focus();
    } else if (e.repeat) {
      // held down, it would run through all of it
    } else if (e.key === "Escape") end("skipped");
    else if (e.key === "ArrowRight" || (!inside && (e.key === "Enter" || e.key === " "))) step(1);
    else if (e.key === "ArrowLeft") step(-1);
    else return;
    e.preventDefault();
  };
  document.addEventListener("keydown", onKey, true);

  // a press beside the card leaves the focus on it (mousedown: a pointerdown held back would also
  // stop the bar from moving the window)
  el.addEventListener("mousedown", (e) => !card.contains(e.target as Node) && e.preventDefault());
  el.addEventListener("click", (e) => {
    const act = (e.target as Element).closest<HTMLElement>("[data-act]")?.dataset.act;
    if (act === "skip") end("skipped");
    else if (act) step(act === "back" ? -1 : 1);
    // a click beside it: the card says where it goes on
    else if (!card.contains(e.target as Node) && !still) card.animate([{ scale: 1 }, { scale: 1.04 }, { scale: 1 }], { duration: 260, easing: "ease-out" });
  });

  document.body.appendChild(el);
  show(0);
  requestAnimationFrame(frame);
  return () => end("left");
}
