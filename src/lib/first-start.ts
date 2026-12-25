/* first-start.ts — what depends on whether somebody is new to Fumen: only then the tours come by themselves
 * (views/tours.ts), and the visualizer starts with Stage. Only the very first start can tell, as from the next
 * one on they have settings like anybody else. So it's asked once, and the answer is saved. */
import { seenVersion } from "./changelog";
import { setPrefs, store } from "./store";
import type { UiPrefs } from "./types";
import { newLookDue } from "./unveil-state";

/** Right after the settings are read, before anything else is saved. `pages`: the ones with a tour. */
export function settleFirstStart(pages: readonly string[]): void {
  const s = store.settings;
  if (!s || s.ui.toursSeen) return;
  // an earlier start left something behind: a setting, the answer to the terms, or the version it was
  const before = Object.keys(s.ui).length > 0 || s.termsAsked || seenVersion() !== null;
  setPrefs({
    toursSeen: before ? [...pages] : [],
    ...(before ? {} : { feedbackTold: true }),
    // only the style: the rest goes on following the defaults (visPrefs)
    ...(s.ui.visualizer ? {} : { visualizer: { style: store.prefs.visualizer.style } as UiPrefs["visualizer"] }),
  });
}

/** The first start of the new design after an update. Its pages have a colour each; before 1.6 the accent came
 * from the artwork unless a fixed one was picked, and with that saved the new design would start without them.
 * A fixed one stays. */
export function settleNewLook(): void {
  if (newLookDue() && store.prefs.accentMode === "dynamic") setPrefs({ accentMode: "section" });
}
