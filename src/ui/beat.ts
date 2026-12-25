/* beat.ts — the app moves with the song that plays: on every beat of its beatmap the logo, the play
 * buttons and Home's ring give a little, and osu!'s triangles surge (band-triangles.ts). A bar's first beat is
 * stronger, and so is kiai.
 *
 * Between two beats there's only a timer. It all rests with "Reduce motion", under the fullscreen
 * player, and when osu! is open and Fumen isn't the window in use. */
import { loadChart } from "../lib/charts";
import { Emitter } from "../lib/emitter";
import { outputLatency } from "../lib/eq";
import { store } from "../lib/store";
import { beatAt, inKiai } from "../lib/vis/beat";
import { player, type NowPlaying } from "../player";
import { reduceMotion } from "./controls";
import { osuOpen } from "./osu-launch";
import { softArtByHand } from "./soft-art";

export const beats = new Emitter<{
  /** how strong it is: 1 a bar's first beat, more in kiai */
  beat: number;
}>();

/** ms between two beats at least: a faster song is followed on every second one, or fourth */
const FASTEST = 290;

/** what gives on a beat, and how far */
const GIVES: [of: string, by: number][] = [
  [".tb-mark", 0.17],
  [".player-bar .pb-play", 0.05],
  [".view:not([hidden]) .home-ring", 0.05],
  [".card.playing:not(.paused) .card-play, .home-play.playing:not(.paused)", 0.06],
];

let timing: { beats: number[]; kiai: number[] } | null = null;
let timer = 0;
let last = Number.NaN;

const resting = (): boolean => document.hidden || reduceMotion() || document.body.classList.contains("fs-open") || (osuOpen() && !document.hasFocus());

/** Waits for the song's next beat, and gives the one that's just there. */
function follow(): void {
  clearTimeout(timer);
  if (!timing || !player.playing) return;
  const { rate } = player;
  const heard = (player.audio.currentTime - outputLatency() * rate) * 1000 + (store.prefs.visualizer?.offset ?? 0);
  const b = beatAt(timing.beats, heard);
  if (!b) return;
  const ms = b.length / rate;
  const every = ms >= FASTEST ? 1 : ms * 2 >= FASTEST ? 2 : 4;
  if (b.key !== last && b.phase < 0.4 && b.inBar % every === 0 && !resting()) give((b.inBar === 0 ? 1 : 0.62) * (inKiai(timing.kiai, heard) ? 1.5 : 1), ms * every);
  last = b.key;
  timer = window.setTimeout(follow, Math.max(12, (1 - b.phase) * ms + 1));
}

function give(strength: number, ms: number): void {
  beats.emit("beat", strength);
  const duration = Math.min(620, ms * 1.1);
  for (const [of, by] of GIVES)
    for (const el of document.querySelectorAll<HTMLElement>(of)) el.animate([{ scale: 1 + by * strength }, { scale: 1 }], { duration, easing: "cubic-bezier(.2, .8, .3, 1)" });
}

function load(np: NowPlaying | null): void {
  timing = null;
  clearTimeout(timer);
  const id = np && store.snap?.maps[np.map]?.id;
  if (!id) return;
  loadChart(id).then(
    (d) => {
      if (player.now !== np) return;
      timing = d;
      follow();
    },
    () => {}, // no beat then
  );
}

export function initBeat(): void {
  if (softArtByHand) return;
  player.bus.on("track", load);
  player.bus.on("state", follow);
  player.bus.on("rate", follow);
  player.audio.addEventListener("seeked", follow);
}
