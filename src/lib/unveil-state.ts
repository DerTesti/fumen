/* unveil-state.ts — the first start of 1.6 for whoever used Fumen before: it opens in the design they know
 * (classic/), and the new one comes over it (ui/unveil.ts). Once. How it goes:
 *
 *   start.ts      it's due: noted as started, and on to classic.html
 *   classic       shows its Home for a moment, then goes back to index.html (leaveOld)
 *   unveil.js     (public/) keeps the browser's last picture of it on screen while the new design starts
 *   main.ts       the new one comes over it, then one window says what's new (views/new-look.ts)
 *
 * In between it's only kept for this window, so a start that goes wrong is followed by a plain one. */

/** in localStorage: "started", then "done" once the window about it is answered */
const STATE = "fumen.newLook";
/** in sessionStorage: "old" for the classic page, "new" for the page after it (unveil.js reads it too) */
const PAGE = "fumen.unveil";
/** the version Fumen last ran here (lib/changelog.ts) */
const SEEN = "fumen.seenVersion";

const get = (s: Storage, key: string): string | null => {
  try {
    return s.getItem(key);
  } catch {
    return null;
  }
};

/** Whether `version` is from before the new design. */
export const isOld = (version: string | null): boolean => {
  if (!version) return false;
  const [major, minor] = version.split(".").map(Number);
  return major < 1 || (major === 1 && minor < 6);
};

/** At the window's start: true when the old design should be shown first. */
export function beginUnveil(): boolean {
  if (get(localStorage, STATE) || !isOld(get(localStorage, SEEN))) return false;
  try {
    localStorage.setItem(STATE, "started");
    // a picture of a whole window that moves is too slow there (ui/soft-art.ts), or isn't wanted: the window only
    if (/Linux/.test(navigator.userAgent) || matchMedia("(prefers-reduced-motion: reduce)").matches) return false;
    sessionStorage.setItem(PAGE, "old");
    return true;
  } catch {
    return false;
  }
}

/** Once more from the start, to look at it. */
export function unveilAgain(): void {
  localStorage.setItem(STATE, "started");
  sessionStorage.setItem(PAGE, "old");
  location.replace("/classic.html");
}

/** The window about the new design is still to come. */
export const newLookDue = (): boolean => get(localStorage, STATE) === "started";
export const newLookDone = (): void => localStorage.setItem(STATE, "done");

/** In the classic page: it's only here to be left. */
export const showingOld = (): boolean => get(sessionStorage, PAGE) === "old";

/** ms the old design is shown for once it's all there, and how long that may take */
const LOOK = 1100;
const PATIENCE = 2500;

/** From the classic page to the new one, as soon as `root` has been looked at. `still`: without the show.
 * A click or a key goes on at once. */
export async function leaveOld(root: ParentNode | null, still: boolean): Promise<void> {
  const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
  if (root && !still) {
    const style = document.createElement("style");
    style.textContent = "@view-transition { navigation: auto; }";
    document.head.append(style);
    const on = new Promise<void>((go) => {
      for (const type of ["pointerdown", "keydown", "wheel"])
        addEventListener(type, (e) => (e.preventDefault(), e.stopImmediatePropagation(), go()), { capture: true, passive: false });
    });
    const there = async (): Promise<void> => {
      const begun = performance.now();
      const missing = () =>
        root.querySelector(".skeleton") ||
        [...root.querySelectorAll("img")].some((i) => !i.complete && i.getBoundingClientRect().top < innerHeight && i.getBoundingClientRect().left < innerWidth);
      do await wait(60);
      while (missing() && performance.now() - begun < PATIENCE);
      await wait(LOOK);
    };
    await Promise.race([there(), on]);
  }
  if (root && !still) sessionStorage.setItem(PAGE, "new");
  else sessionStorage.removeItem(PAGE);
  location.replace("/index.html");
}
