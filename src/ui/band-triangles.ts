/* band-triangles.ts — draws osu!'s triangles rising through the top band of a page (how they move:
 * lib/triangle-field.ts). Every band that comes into the app gets a canvas behind its content, in
 * place of the still pattern in its CSS (--triangles).
 *
 * All bands show the same field, so the triangles stay where they are from one page to the next.
 * With a song playing they surge on its beats (beat.ts).
 *
 * They come to a rest with "Reduce motion", under the fullscreen player, and when osu! is open and
 * Fumen isn't the window in use: the game gets the computer to itself. On Linux the still pattern
 * stays; a canvas repainted every frame costs too much there (soft-art.ts). */
import { fill, RATIO, rise, type Triangle } from "../lib/triangle-field";
import { events } from "../lib/store";
import { beats } from "./beat";
import { reduceMotion } from "./controls";
import { osuOpen } from "./osu-launch";
import { softArtByHand } from "./soft-art";

/** a score's top has its cover over everything, so only the ones without one */
const BANDS = ".view-head, .hero, .res:not(:has(.res-art img)), .match-head, .welcome-view";

/** the faintest and the strongest triangle, white on the band's colour */
const SHADES = { dark: [0.026, 0.085], light: [0.16, 0.51] };

/** the field is at least this tall, px: bands of different heights show the same one */
const FIELD = 640;

/** ms between two frames: about 72 a second at most, half of it while another window is in front */
const GAP = 11;
const GAP_BEHIND = 28;

interface Band {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  w: number;
  h: number;
  scale: number;
  /** on screen, not scrolled away */
  shown: boolean;
}

const bands = new Map<HTMLElement, Band>();
let field: Triangle[] = [];
let width = 0;
let height = 0;

let raf = 0;
let last = 0;
/** 0 at rest, 1 at full speed; it eases between the two */
let speed = 1;
/** what's left of the last beat's push, 1 for a bar's first */
let push = 0;

const resized = new ResizeObserver((entries) => {
  for (const e of entries) measure(e.target as HTMLElement);
  fit();
  // a canvas is empty after a new size: drawn before the page is
  for (const e of entries) draw(bands.get(e.target as HTMLElement));
});

const seen = new IntersectionObserver((entries) => {
  for (const e of entries) {
    const band = bands.get(e.target as HTMLElement);
    if (band) band.shown = e.isIntersecting;
  }
  wake();
});

function attach(el: HTMLElement): void {
  if (bands.has(el)) return;
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  canvas.className = "tri";
  canvas.setAttribute("aria-hidden", "true");
  bands.set(el, { canvas, ctx, w: 0, h: 0, scale: 1, shown: true });
  el.classList.add("tri-live");
  el.append(canvas);
  measure(el);
  fit();
  draw(bands.get(el));
  resized.observe(el);
  seen.observe(el);
  wake();
}

/** Bands that have left the page. */
function sweep(): void {
  for (const el of bands.keys()) {
    if (el.isConnected) continue;
    resized.unobserve(el);
    seen.unobserve(el);
    bands.delete(el);
  }
}

function measure(el: HTMLElement): void {
  const band = bands.get(el);
  if (!band) return;
  const scale = Math.min(2, window.devicePixelRatio || 1);
  const w = el.clientWidth;
  const h = el.clientHeight;
  if (w === band.w && h === band.h && scale === band.scale) return;
  Object.assign(band, { w, h, scale });
  band.canvas.width = Math.max(1, Math.round(w * scale));
  band.canvas.height = Math.max(1, Math.round(h * scale));
}

/** The field for the widest and the tallest band there is. */
function fit(): void {
  let w = 0;
  let h = FIELD;
  for (const band of bands.values()) {
    w = Math.max(w, band.w);
    h = Math.max(h, band.h);
  }
  if (!w || (w === width && h === height)) return;
  field = fill(field, w, h, height);
  width = w;
  height = h;
}

function draw(band: Band | undefined): void {
  if (!band?.w) return;
  const { ctx, w, h, scale } = band;
  const [low, high] = SHADES[document.documentElement.dataset.theme === "light" ? "light" : "dark"];
  ctx.setTransform(scale, 0, 0, scale, 0, 0);
  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = "#fff";
  const light = 1 + 0.55 * push;
  for (const t of field) {
    if (t.y >= h) continue;
    const x = t.x * w;
    const foot = t.y + t.size * RATIO;
    ctx.globalAlpha = (low + (high - low) * t.shade) * light;
    ctx.beginPath();
    ctx.moveTo(x, t.y);
    ctx.lineTo(x + t.size / 2, foot);
    ctx.lineTo(x - t.size / 2, foot);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

/** Whether they should be at rest now. */
const resting = (): boolean => reduceMotion() || (osuOpen() && !document.hasFocus());

/** Whether nobody could see them move. */
function hidden(): boolean {
  if (document.hidden || document.body.classList.contains("fs-open")) return true;
  for (const band of bands.values()) if (band.shown) return false;
  return true;
}

function frame(now: number): void {
  raf = 0;
  sweep();
  if (hidden()) return;
  const gap = now - last;
  if (gap >= (document.hasFocus() ? GAP : GAP_BEHIND)) {
    last = now;
    const dt = Math.min(0.1, gap / 1000);
    const goal = resting() ? 0 : 1;
    speed += (goal - speed) * (1 - Math.exp(-dt / 0.25));
    if (!goal && speed < 0.02) {
      speed = 0;
      return;
    }
    push *= Math.exp(-dt / 0.2);
    rise(field, dt * speed * (1 + 5 * push), height);
    for (const band of bands.values()) if (band.shown) draw(band);
  }
  raf = requestAnimationFrame(frame);
}

/** Starts them moving again, if there's something to see. */
function wake(): void {
  if (raf || hidden() || (resting() && speed === 0)) return;
  last = performance.now();
  raf = requestAnimationFrame(frame);
}

/** Watches the app for bands from now on. */
export function initBandTriangles(app: HTMLElement): void {
  if (softArtByHand) return;
  if (reduceMotion()) speed = 0;
  app.querySelectorAll<HTMLElement>(BANDS).forEach(attach);
  new MutationObserver((records) => {
    for (const r of records) {
      for (const n of r.addedNodes) {
        if (!(n instanceof HTMLElement)) continue;
        if (n.matches(BANDS)) attach(n);
        n.querySelectorAll<HTMLElement>(BANDS).forEach(attach);
      }
      // a band whose content was written anew: its canvas goes back in
      const band = r.removedNodes.length ? bands.get(r.target as HTMLElement) : undefined;
      if (band && !band.canvas.isConnected && r.target.isConnected) (r.target as HTMLElement).append(band.canvas);
    }
  }).observe(app, { childList: true, subtree: true });

  beats.on("beat", (strength) => (push = Math.max(push, strength)));
  window.addEventListener("focus", wake);
  document.addEventListener("visibilitychange", wake);
  // the fullscreen player opening and closing, seen at the body's class
  new MutationObserver(wake).observe(document.body, { attributes: true, attributeFilter: ["class"] });
  events.on("prefs", () => {
    // another theme has other shades
    for (const band of bands.values()) draw(band);
    wake();
  });
}
