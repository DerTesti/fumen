/* unveil.ts — the new design comes over the old one, once, after the update to 1.6 (lib/unveil-state.ts):
 * plates in the pages' colours run across the window, on the last of them Fumen's mark is played note by
 * note, and then the slant cuts the new design free from the right, its Home building up behind the edge.
 *
 * Under it all lies the browser's last picture of the old page (public/unveil.js). What moves for long only
 * moves by transform, so the app starting up behind it doesn't make it stutter.
 *
 * It always has its sounds, also with SFX at 0: whether you want them otherwise is asked right after it. */
import { whenAt } from "../lib/easing";
import { DEFAULT_PREFS, store } from "../lib/store";
import { clickSound, sliderSound, wakeSounds } from "./click-sounds";
import { reduceMotion } from "./controls";
import { arrive } from "./motion";
import { hueColor, hueOf } from "./theme";

declare global {
  interface Window {
    /** there when this start comes from the old design */
    __unveil?: { picture: { ready: Promise<unknown> } | null; end: () => void };
  }
}

/** ms: a plate's way across the window, and how long after the last one the next sets out */
const PLATE = 660;
const STAGGER = 75;
/** ms: the mark's first note lands, and the time between two: sixteenths at 125 bpm */
const FIRST = 920;
const BEAT = 120;
/** ms: the cut sets out, and its way */
const CUT = 2040;
const ACROSS = 660;

const EASE = [0.72, 0, 0.18, 1] as const;
const css = (b: readonly number[]): string => `cubic-bezier(${b.join(", ")})`;

const PLATES = ["history", "skills", "library", "browse", "home"] as const;

const MARK = `<svg class="uv-mark" viewBox="0 0 24 22" aria-hidden="true">
  <rect class="uv-line" x="1" y="20" width="22" height="1.3" rx=".65"/>
  <rect class="uv-note" x="2.6" y="14.6" width="4.2" height="2.7" rx="1.2"/>
  <rect class="uv-note" x="7.6" y="10.6" width="4.2" height="2.7" rx="1.2"/>
  <rect class="uv-note" x="12.6" y="6.6" width="4.2" height="2.7" rx="1.2"/>
  <rect class="uv-hold" x="17.6" y="-1" width="4.2" height="6.3" rx="1.4"/>
  <rect class="uv-note" x="17.6" y="2.6" width="4.2" height="2.7" rx="1.2"/>
</svg>`;

/** Once the app has its start behind it and the window runs smoothly (or after a while anyway). The old design
 * stands still until then, so nobody sees a wait. */
function settled(): Promise<void> {
  return new Promise((done) => {
    const begun = performance.now();
    let last = begun;
    let smooth = 0;
    const frame = (now: number): void => {
      smooth = now - last < 26 ? smooth + 1 : 0;
      last = now;
      if (smooth >= 12 || now - begun > 1600) done();
      else requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  });
}

/** Plays it over `view`, the page that's open; done when the new design is all there is. */
export async function unveil(app: HTMLElement, view: HTMLElement | null): Promise<void> {
  const from = window.__unveil;
  delete window.__unveil;
  const stage = document.getElementById("unveil");
  if (!from) return;
  if (!stage || reduceMotion() || document.hidden) return from.end();
  const { picture } = from;
  try {
    await picture?.ready;
  } catch {
    // given up by the browser (the window was resized, say): the new design is simply there
    return from.end();
  }

  const loud = store.prefs.clickSounds || DEFAULT_PREFS.clickSounds;
  const W = innerWidth;
  const H = innerHeight;
  /** a slanted edge stands this far out at its ends */
  const lean = H * 0.1;
  const start = W + lean * 1.4;
  const stop = -lean * 1.4;
  const run: Animation[] = [];
  const move = (el: Element, frames: Keyframe[], o: KeyframeAnimationOptions): Animation => {
    const a = el.animate(frames, { fill: "both", easing: css(EASE), ...o });
    run.push(a);
    return a;
  };
  /** something to do at a moment of it, sooner when it's hurried along */
  const at = (ms: number, then: () => void): void => void move(stage, [], { duration: ms, fill: "none" }).finished.then(then, () => {});
  const plate = (cls: string, color: string): HTMLElement => {
    const el = document.createElement("i");
    el.className = `uv-plate ${cls}`;
    el.style.cssText = `--c:${color};width:${W + lean * 4}px;transform:translateX(${start}px) skewX(-11.31deg)`;
    el.innerHTML = "<i></i>";
    stage.append(el);
    return el;
  };
  const way = (to = stop): Keyframe[] => [{ transform: `translateX(${start}px) skewX(-11.31deg)` }, { transform: `translateX(${to}px) skewX(-11.31deg)` }];

  // all of it is made before anything moves, just outside the window, so it's drawn by then
  const plates = PLATES.map((page) => plate("", hueColor(hueOf(page))));
  const logo = document.createElement("div");
  logo.className = "uv-logo";
  logo.innerHTML = `${MARK}<b>${[..."Fumen"].map((c) => `<span><i>${c}</i></span>`).join("")}</b><em><span>1.6</span></em>`;
  stage.append(logo);
  const strips = [plate("uv-dark", "#181014"), plate("uv-light", "#fff")];
  wakeSounds(loud);
  await settled();

  // the old design is pushed aside a little
  const root = document.documentElement;
  if (picture) move(root, [{ transform: "none" }, { transform: `translateX(${-W * 0.1}px)` }], { duration: PLATE + 200, pseudoElement: "::view-transition-old(root)" });
  plates.forEach((el, i) => move(el, way(), { duration: PLATE, delay: i * STAGGER }));
  at(60, () => clickSound("wave-pop-in", loud));

  // the mark: its notes fall as in a chart, all at one speed, and each brings a letter
  logo.classList.add("on");
  move(logo.querySelector(".uv-line")!, [{ transform: "scaleX(0)" }, { transform: "scaleX(1)" }], { duration: 340, delay: FIRST - 190, easing: "cubic-bezier(.16, 1, .3, 1)" });
  const fall = H * 0.75;
  logo.querySelectorAll(".uv-note, .uv-hold").forEach((note, i, all) => {
    // the long note is one: its body comes down with its head
    const n = Math.min(i, 3);
    const lands = FIRST + n * BEAT;
    const time = 430;
    move(note, [{ translate: `0 ${-fall}px` }, { translate: "0 0" }], { duration: time, delay: lands - time, easing: "linear" });
    move(note, [{ scale: "1.22 .62" }, { scale: ".95 1.1", offset: 0.4 }, { scale: "1 1" }], { duration: 300, delay: lands, easing: "ease-out", fill: "none" });
    if (i !== all.length - 1) at(lands, () => sliderSound(0.15 + n * 0.25, loud));
  });
  logo.querySelectorAll("b i").forEach((letter, i) =>
    move(letter, [{ transform: "translateY(112%) rotate(7deg)" }, { transform: "none" }], { duration: 520, delay: FIRST - 40 + i * BEAT * 0.8, easing: "cubic-bezier(.2, 1.25, .35, 1)" }),
  );
  move(logo.querySelector("em")!, [{ transform: "translateX(40px) skewX(-11.31deg)", opacity: 0 }, { transform: "translateX(0) skewX(-11.31deg)", opacity: 1 }], { duration: 420, delay: FIRST + BEAT * 4.5, easing: "cubic-bezier(.16, 1, .3, 1)" });
  // while it stands it drifts on, then the cut takes it along
  move(logo, [{ transform: "translateX(26px)" }, { transform: "translateX(-14px)" }], { duration: CUT - FIRST + 400, delay: FIRST - 400, easing: "cubic-bezier(.1, .6, .5, 1)" });

  // the cut: a dark and a light strip just ahead of the new design
  move(strips[0], way(), { duration: ACROSS, delay: CUT - 36 });
  move(strips[1], way(), { duration: ACROSS, delay: CUT - 9 });
  const open = (x: number): string => `polygon(${x + lean}px 0, ${W + 1}px 0, ${W + 1}px ${H}px, ${x - lean}px ${H}px)`;
  const cut = move(picture ? root : app, [{ clipPath: open(start) }, { clipPath: open(stop) }], { duration: ACROSS, delay: CUT, ...(picture ? { pseudoElement: "::view-transition-new(fresh)" } : {}) });
  /** ms after the cut set out until its edge is at a place across the window (0 to 1) */
  const passes = (x: number): number => whenAt((start - x * W) / (start - stop), EASE) * ACROSS;
  at(CUT, () => {
    clickSound("overlay-big-pop-in", loud);
    if (view?.isConnected) arrive(view, passes);
    for (const el of app.querySelectorAll<HTMLElement>(".toolbar > *, .nav > *")) {
      const r = el.getBoundingClientRect();
      if (r.width) el.animate([{ translate: "0 -100%" }, { translate: "0 0" }], { duration: 520, delay: passes(r.left / W), easing: "cubic-bezier(.16, 1, .3, 1)", fill: "backwards" });
    }
  });

  // a click or a key gets it over with
  const hurry = (e: Event): void => {
    e.preventDefault();
    e.stopImmediatePropagation();
    for (const a of run) a.updatePlaybackRate(5);
  };
  const types = ["pointerdown", "keydown"];
  for (const type of types) addEventListener(type, hurry, true);
  try {
    await cut.finished;
  } catch {
    /* taken off the page: as good as over */
  }
  for (const type of types) removeEventListener(type, hurry, true);
  for (const a of run) a.cancel();
  from.end();
}
