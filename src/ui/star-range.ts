/* star-range.ts — a dual-thumb star rating range (0–10, 10 meaning "and up"): on the top of Browse's
 * filters menu, and as the library's slider, whose track is the star colours themselves. */
import { fixed, srColor, srInk } from "../lib/format";
import { updateRange } from "./controls";
import { t } from "../lib/i18n";

const MAX = 10;

/** The library's star slider: both ends say their value, in its star colour. */
export function starSlider(change: (min: number, max: number) => void): { el: HTMLElement; set: (min: number, max: number) => void } {
  const el = document.createElement("div");
  el.className = "stars";
  const stops = Array.from({ length: 21 }, (_, i) => `${srColor(Math.max(0.1, i / 2))} ${i * 5}%`).join(", ");
  el.innerHTML = `
    <div class="stars-track" style="--spectrum:${stops}"></div>
    <output class="stars-end num" data-end="lo"></output>
    <output class="stars-end num" data-end="hi"></output>
    <input type="range" min="0" max="${MAX}" step="0.1" aria-label="${t("Minimum stars")}" />
    <input type="range" min="0" max="${MAX}" step="0.1" aria-label="${t("Maximum stars")}" />`;
  const [lo, hi] = [...el.querySelectorAll("input")];
  const ends = [...el.querySelectorAll("output")];
  const paint = () => {
    [+lo.value, +hi.value].forEach((v, i) => {
      el.style.setProperty(i ? "--hi" : "--lo", String(v / MAX));
      const open = i ? v >= MAX : v <= 0;
      ends[i].textContent = i && open ? `${MAX}+` : fixed(v, 1);
      ends[i].style.cssText = `--c:${srColor(Math.max(0.1, v))};--ink:${srInk(v)}`;
    });
  };
  let timer = 0;
  const moved = (own: HTMLInputElement, other: HTMLInputElement, low: boolean) => {
    if (low ? +own.value > +other.value : +own.value < +other.value) own.value = other.value;
    paint();
    clearTimeout(timer);
    timer = window.setTimeout(() => change(+lo.value, +hi.value >= MAX ? Infinity : +hi.value), 60);
  };
  lo.addEventListener("input", () => moved(lo, hi, true));
  hi.addEventListener("input", () => moved(hi, lo, false));
  const set = (min: number, max: number) => {
    lo.value = String(min);
    hi.value = String(max === Infinity ? MAX : max);
    paint();
  };
  set(0, Infinity);
  return { el, set };
}

/** `value.max` Infinity: no upper end. `change` hears the range a moment after it moves. */
export function starRange(value: { min: number; max: number }, change: (min: number, max: number) => void): HTMLElement {
  const wrap = document.createElement("div");
  wrap.className = "sr-range";
  wrap.innerHTML = `
    <div class="menu-group">${t("Star rating")}</div>
    <div class="sr-range-val num"></div>
    <div class="sr-range-track">
      <input type="range" class="sr-lo" min="0" max="${MAX}" step="0.1" aria-label="${t("Minimum stars")}" />
      <input type="range" class="sr-hi" min="0" max="${MAX}" step="0.1" aria-label="${t("Maximum stars")}" />
    </div>`;
  const lo = wrap.querySelector<HTMLInputElement>(".sr-lo")!;
  const hi = wrap.querySelector<HTMLInputElement>(".sr-hi")!;
  const val = wrap.querySelector<HTMLElement>(".sr-range-val")!;
  lo.value = String(value.min);
  hi.value = String(value.max === Infinity ? MAX : value.max);
  const paint = () => {
    const a = +lo.value;
    const b = +hi.value;
    wrap.style.setProperty("--lo", `${(a / MAX) * 100}%`);
    wrap.style.setProperty("--hi", `${(b / MAX) * 100}%`);
    val.textContent = b >= MAX ? (a > 0 ? t("{sr}+ stars", { sr: fixed(a, 1) }) : t("Any")) : t("{lo} – {hi} stars", { lo: fixed(a, 1), hi: fixed(b, 1) });
  };
  let timer = 0;
  const commit = () => {
    clearTimeout(timer);
    timer = window.setTimeout(() => change(+lo.value, +hi.value >= MAX ? Infinity : +hi.value), 60);
  };
  lo.addEventListener("input", () => {
    if (+lo.value > +hi.value) lo.value = hi.value;
    paint();
    commit();
  });
  hi.addEventListener("input", () => {
    if (+hi.value < +lo.value) hi.value = lo.value;
    paint();
    commit();
  });
  [lo, hi].forEach(updateRange);
  paint();
  return wrap;
}
