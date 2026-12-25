/* theme.ts — the page's colour, the covers that move with the cursor, and the themes.
 *
 * - Every page has a hue of its own, the way each overlay in osu!lazer has one. The greys are tinted
 *   with it (--h and --s in tokens.css) and the accent is that hue at full strength. In Settings the
 *   colour can come from the artwork instead, or stay one fixed colour on every page.
 *   Colours from outside are clamped in HSL so they work as a surface AND as text.
 * - A cover at the top of a page (.parallax, shell.css) moves a little against the cursor, as the
 *   background behind osu!lazer's menus does.
 */
import { t } from "../lib/i18n";
import { DEFAULT_ACCENT, store } from "../lib/store";
import type { Route } from "../lib/router";

export const ACCENT_PRESETS = [
  { label: t("Pink"), color: "#ff66aa" },
  { label: t("Magenta"), color: "#e040fb" },
  { label: t("Violet"), color: "#8b7cff" },
  { label: t("Coral"), color: "#ff7a5c" },
  { label: t("Amber"), color: "#f0a63a" },
  { label: t("Lime"), color: "#8bd450" },
  { label: t("Teal"), color: "#39c5bb" },
  { label: t("Sky"), color: "#4fa8ff" },
];

/** each page's hue in degrees */
const HUES: Record<Route["name"], number> = {
  home: 333,
  welcome: 333,
  library: 165,
  collection: 165,
  set: 165,
  history: 45,
  score: 45,
  tries: 45,
  skills: 92,
  browse: 200,
  pools: 352,
  care: 26,
  settings: 200,
};
export const hueOf = (page: Route["name"]): number => HUES[page];

// ── colour maths ───────────────────────────────────────────────────────────
type RGB = [number, number, number];

function hexToRgb(hex: string): RGB | null {
  const h = hex.trim().replace("#", "");
  const n = h.length === 3 ? h.split("").map((c) => c + c).join("") : h;
  const v = parseInt(n, 16);
  if (!Number.isFinite(v) || n.length !== 6) return null;
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
}

function rgbToHsl(r: number, g: number, b: number): RGB {
  r /= 255;
  g /= 255;
  b /= 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  let h = 0;
  let s = 0;
  const l = (max + min) / 2;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h /= 6;
  }
  return [h * 360, s, l];
}

function hslToRgb(h: number, s: number, l: number): RGB {
  h = (((h % 360) + 360) % 360) / 360;
  const hue = (p: number, q: number, t: number) => {
    if (t < 0) t += 1;
    if (t > 1) t -= 1;
    if (t < 1 / 6) return p + (q - p) * 6 * t;
    if (t < 1 / 2) return q;
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
    return p;
  };
  if (s === 0) return [l * 255, l * 255, l * 255].map(Math.round) as RGB;
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  return [hue(p, q, h + 1 / 3), hue(p, q, h), hue(p, q, h - 1 / 3)].map((v) => Math.round(v * 255)) as RGB;
}

export const hueColor = (h: number): string => toHex(hslToRgb(h, 1, 0.7));

const toHex = (rgb: number[]): string => `#${rgb.map((v) => v.toString(16).padStart(2, "0")).join("")}`;
const clamp = (v: number, a: number, b: number): number => Math.min(b, Math.max(a, v));

function luminance([r, g, b]: RGB): number {
  const f = (c: number) => {
    c /= 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}

/** Bounded accent variants from any source colour. `light`: for the light theme, where the ink
 * (accent as text) has to be dark instead of light. */
export function deriveAccent(color: string, light = false): { accent: string; ink: string; onAccent: string } {
  const rgb = hexToRgb(color) ?? hexToRgb(DEFAULT_ACCENT)!;
  const [h, s0, l0] = rgbToHsl(...rgb);
  const s = clamp(s0, 0.6, 1);
  const l = clamp(l0, 0.6, 0.72);
  const accent = hslToRgb(h, s, l);
  const ink = light ? hslToRgb(h, clamp(s, 0.55, 0.9), h > 35 && h < 190 ? 0.26 : 0.38) : hslToRgb(h, clamp(s, 0.6, 1), clamp(l + 0.14, 0.78, 0.86));
  return { accent: toHex(accent), ink: toHex(ink), onAccent: luminance(accent) > 0.24 ? toHex(hslToRgb(h, 0.5, 0.08)) : "#ffffff" };
}

// ── accent ─────────────────────────────────────────────────────────────────
let contentAccent: string | null = null;
let page: Route["name"] = "home";

/** The page on screen, for its colour. */
export function setPage(name: Route["name"]): void {
  if (name === page) return;
  page = name;
  refreshAccent();
}

function applyAccent(color: string): void {
  const light = store.prefs.theme === "light";
  const a = deriveAccent(color, light);
  const root = document.documentElement.style;
  // the ink on the dark stages the light theme keeps (the fullscreen player)
  root.setProperty("--accent-ink-dark", light ? deriveAccent(color).ink : a.ink);
  root.setProperty("--accent", a.accent);
  root.setProperty("--accent-ink", a.ink);
  root.setProperty("--on-accent", a.onAccent);
  // the greys take the hue too, less of it the greyer the colour is
  const [h, sat] = rgbToHsl(...(hexToRgb(color) ?? hexToRgb(DEFAULT_ACCENT)!));
  root.setProperty("--h", h.toFixed(1));
  root.setProperty("--s", clamp(sat * 1.6, 0.1, 1).toFixed(2));
}

function refreshAccent(): void {
  const p = store.prefs;
  if (p.accentMode === "fixed") return applyAccent(p.accent || DEFAULT_ACCENT);
  applyAccent(p.accentMode === "dynamic" && contentAccent ? contentAccent : hueColor(HUES[page]));
}

/** Average colour of an image, weighted by saturation (otherwise everything averages to grey-brown). */
const colorCache = new Map<string, string | null>();
export function colorFromImage(url: string): Promise<string | null> {
  if (colorCache.has(url)) return Promise.resolve(colorCache.get(url)!);
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.decoding = "async";
    img.onload = () => {
      try {
        const N = 48;
        const c = document.createElement("canvas");
        c.width = N;
        c.height = N;
        const ctx = c.getContext("2d", { willReadFrequently: true })!;
        ctx.drawImage(img, 0, 0, N, N);
        const d = ctx.getImageData(0, 0, N, N).data;
        let r = 0;
        let g = 0;
        let b = 0;
        let w = 0;
        for (let i = 0; i < d.length; i += 4) {
          const R = d[i];
          const G = d[i + 1];
          const B = d[i + 2];
          const mx = Math.max(R, G, B);
          const mn = Math.min(R, G, B);
          const sat = mx === 0 ? 0 : (mx - mn) / mx;
          if ((mx < 30 || mx > 245) && sat < 0.18) continue;
          const wt = sat * sat + 0.02;
          r += R * wt;
          g += G * wt;
          b += B * wt;
          w += wt;
        }
        const out = w > 0 ? toHex([r / w, g / w, b / w].map((v) => Math.round(clamp(v, 0, 255)))) : null;
        colorCache.set(url, out);
        resolve(out);
      } catch {
        colorCache.set(url, null);
        resolve(null);
      }
    };
    img.onerror = () => {
      colorCache.set(url, null);
      resolve(null);
    };
    img.src = url;
  });
}

// ── the artwork's colour ───────────────────────────────────────────────────
/**
 * Reports the image that currently "owns" the screen (an open map's cover, the playing track's),
 * for the accent "from the artwork"; `null` falls back to the page's colour.
 */
let contentToken = 0;
export function setContentArt(url: string | null): void {
  const token = ++contentToken;
  if (!url) {
    contentAccent = null;
    refreshAccent();
    return;
  }
  colorFromImage(url).then((c) => {
    if (token !== contentToken) return;
    contentAccent = c;
    refreshAccent();
  });
}

export function applyAppearance(): void {
  const p = store.prefs;
  const root = document.documentElement;
  root.dataset.theme = p.theme;
  root.classList.toggle("reduce-motion", p.reduceMotion);
  root.classList.toggle("one-colour", p.accentMode !== "section");
  refreshAccent();
}

/** The covers marked .parallax move a little against the cursor. */
export function initParallax(): void {
  if (document.documentElement.classList.contains("linux")) return;
  let due = 0;
  window.addEventListener(
    "pointermove",
    (e) => {
      if (due || store.prefs.reduceMotion) return;
      due = requestAnimationFrame(() => {
        due = 0;
        for (const el of document.querySelectorAll<HTMLElement>(".view .parallax")) {
          el.style.setProperty("--mx", ((e.clientX / innerWidth) * 2 - 1).toFixed(2));
          el.style.setProperty("--my", ((e.clientY / innerHeight) * 2 - 1).toFixed(2));
        }
      });
    },
    { passive: true },
  );
}
