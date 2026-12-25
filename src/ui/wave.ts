/* wave.ts — a chart's density as the shape of the seek bar: one bar per second of the song, as tall
 * as that second is dense. It's a mask (an SVG), so the bar's own colours show through it and follow
 * the page. */
import type { ChartData } from "../lib/types";

/** The mask over `total` ms of song, or null for a chart without notes. */
export function densityMask(d: ChartData, total: number): string | null {
  const { density, start } = d.analysis;
  const max = Math.max(0, ...density);
  if (!max || !(total > 0)) return null;
  const n = total / 1000;
  const at = start / 1000;
  // the bars' gap: a quarter of a second, none once they'd be hairlines
  const w = n > 420 ? 1 : 0.76;
  const bars = density.map((v, i) => {
    // quiet parts stay a thin line, so the song's length is always there
    const h = v ? 14 + 86 * (v / max) ** 0.85 : 7;
    return `M${(at + i).toFixed(2)} 100V${(100 - h).toFixed(1)}h${w}V100z`;
  });
  for (let i = 0; i < at - 0.5; i++) bars.push(`M${i} 100V93h${w}V100z`);
  for (let i = Math.ceil(at + density.length); i < n; i++) bars.push(`M${i} 100V93h${w}V100z`);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n.toFixed(2)} 100" preserveAspectRatio="none"><path d="${bars.join("")}"/></svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
}
