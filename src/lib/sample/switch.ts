/* switch.ts — whether the app shows test data over your own (./index.ts): a made-up week of plays and a
 * tournament that's over, to see the pages full. Only builds for trying things out can: the dev server
 * and those with FUMEN_SAMPLES=1. A release has none of it.
 *
 * The few words it needs are here in both languages rather than in src/locales, which every Fumen
 * carries along. */
import { lang } from "../i18n";
import { flushPrefs } from "../store";

declare global {
  /** this build can show test data. vite.config.ts writes true or false in its place, so ask it right where
   * the test data comes in: only then does a release leave out what's behind it (a constant from another
   * file is known too late, and lib/sample would be packed all the same) */
  const __SAMPLES__: boolean;
}

const KEY = "fumen.samples";

export const say = (en: string, de: string): string => (lang === "de" ? de : en);

export function samplesOn(): boolean {
  try {
    return localStorage.getItem(KEY) === "1";
  } catch {
    return false;
  }
}

/** On or off, from here on. The window starts again with it, as it does for another language. */
export async function switchSamples(on: boolean): Promise<void> {
  if (on) localStorage.setItem(KEY, "1");
  else localStorage.removeItem(KEY);
  await flushPrefs();
  location.reload();
}
