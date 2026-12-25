/* new-look.ts — the one window after the update to 1.6, for whoever used Fumen before: what's new, which
 * design they want and whether it may make sounds. It stands in for the changelog and the question about the
 * sounds (sounds-ask.ts), which would come one after the other. */
import { switchDesign } from "../design";
import type { ChangelogEntry } from "../lib/changelog";
import { t } from "../lib/i18n";
import { DEFAULT_PREFS, flushPrefs, setPrefs, store } from "../lib/store";
import { newLookDone } from "../lib/unveil-state";
import { clickSound } from "../ui/click-sounds";
import { closeAnimated } from "../ui/controls";
import { icon, type IconName } from "../ui/icons";
import { hueOf } from "../ui/theme";
import { openChangelog } from "./changelog";

/** the two Homes, small */
const NEW = `<svg viewBox="0 0 160 84" aria-hidden="true"><rect width="160" height="84" fill="#181014"/><rect width="160" height="9" fill="#241a1f"/><path d="M0 0h19l-2 9H0z" fill="#ff66ab"/><g fill="#6d5a63"><rect x="26" y="3.3" width="13" height="2.4" rx="1"/><rect x="45" y="3.3" width="11" height="2.4" rx="1"/><rect x="62" y="3.3" width="12" height="2.4" rx="1"/></g><path d="M0 9h84l-9 43H0z" fill="#3a2b32"/><path d="M84 9h76v43H75z" fill="#4a9fd8"/><path d="M160 30v22H75l1.6-8c20-12 30 4 48-5 14-7 22-10 35-9z" fill="#cfe9f7"/><path d="M136 9h16l-8.600 43h-16z" fill="#121016" opacity=".85"/><g><path d="M131 45h4l-.6 3h-4z" fill="#ffd966"/><path d="M136 45h4l-.6 3h-4z" fill="#ff8068"/><path d="M137 40h4l-.6 3h-4z" fill="#ff4e6f"/><path d="M141 45h4l-.6 3h-4z" fill="#ff66ab"/><path d="M142 40h4l-.6 3h-4z" fill="#c645b8"/><path d="M143 35h4l-.6 3h-4z" fill="#ff8068"/></g><rect x="7" y="25" width="38" height="5" rx="1.5" fill="#fff"/><rect x="7" y="33" width="22" height="3" rx="1" fill="#b9a5af"/><path d="M8 41h17l-1.200 6H7z" fill="#ff66ab"/><circle cx="79.500" cy="30.500" r="12" fill="#181014"/><circle cx="79.500" cy="30.500" r="8.500" fill="none" stroke="#9ff5dc" stroke-width="2.600"/><g><path d="M0 53h32l-.5 2.400H0z" fill="#4fc0ff"/><path d="M33 53h31l-.5 2.400H32.500z" fill="#7cff4f"/><path d="M65 53h31l-.5 2.400H64.500z" fill="#f6f05c"/><path d="M97 53h31l-.5 2.400H96.500z" fill="#ff4e6f"/><path d="M129 53h31v2.400h-31.500z" fill="#c645b8"/></g><path d="M9 62h32l-3.500 17h-32z" fill="#7a4fae"/><path d="M45 62h32l-3.500 17h-32z" fill="#3f86c0"/><path d="M81 62h32l-3.500 17h-32z" fill="#b8506f"/><path d="M117 62h32l-3.500 17h-32z" fill="#3a8f7c"/></svg>`;
const OLD = `<svg viewBox="0 0 160 84" aria-hidden="true"><rect width="160" height="84" fill="#101014"/><rect width="35" height="84" fill="#17171c"/><rect x="4" y="5" width="27" height="6" rx="3" fill="#26262d"/><g fill="#5a5a66"><rect x="6" y="25" width="16" height="2.400" rx="1.200"/><rect x="6" y="32" width="13" height="2.400" rx="1.200"/><rect x="6" y="39" width="15" height="2.400" rx="1.200"/><rect x="6" y="46" width="18" height="2.400" rx="1.200"/></g><rect x="4" y="15.500" width="27" height="6.500" rx="3" fill="#2b2846"/><rect x="6" y="17.500" width="12" height="2.400" rx="1.200" fill="#a99eff"/><rect x="41" y="7" width="113" height="36" rx="5" fill="#2a2740"/><rect x="47" y="13" width="24" height="24" rx="4" fill="#8b7cff"/><rect x="77" y="16" width="42" height="4.500" rx="2" fill="#fff"/><rect x="77" y="24" width="27" height="2.800" rx="1.400" fill="#9a97ad"/><rect x="77" y="31" width="18" height="6" rx="3" fill="#8b7cff"/><g><rect x="41" y="49" width="35" height="19" rx="4" fill="#3f86c0"/><rect x="80" y="49" width="35" height="19" rx="4" fill="#7a4fae"/><rect x="119" y="49" width="35" height="19" rx="4" fill="#b8506f"/></g><g fill="#5a5a66"><rect x="41" y="72" width="22" height="2.600" rx="1.300"/><rect x="80" y="72" width="26" height="2.600" rx="1.300"/><rect x="119" y="72" width="18" height="2.600" rx="1.300"/></g></svg>`;

/** Done when it's answered. `news`: what the changelog would have shown. */
export function openNewLook(news: ChangelogEntry[]): Promise<void> {
  return new Promise((resolve) => {
    const line = (ic: IconName, page: "home" | "history" | "skills" | "library", text: string) => `<li style="--nh:${hueOf(page)}">${icon(ic)}<span>${text}</span></li>`;
    const design = (value: "new" | "classic", name: string, art: string) =>
      `<label><input type="radio" name="design" value="${value}"${value === "new" ? " checked" : ""} />${art}<b>${name}${icon("check")}</b></label>`;
    const bd = document.createElement("div");
    bd.className = "modal-backdrop dialog-backdrop";
    bd.innerHTML = `
      <div class="modal-panel dialog new-look" role="dialog" aria-modal="true" aria-labelledby="new-look-title">
        <div class="nl-head">
          <h2 id="new-look-title">${t("This is Fumen 1.6")}</h2>
          <p>${t("New look. Your library, your plays and your settings are all still here.")}</p>
        </div>
        <div class="nl-body">
          <ul class="nl-news">
            ${line("home", "home", t("Home shows your last play, your week and this session."))}
            ${line("library", "library", t("Every page has its own colour, and they're all at the top now."))}
            ${line("compass", "skills", t("Skins from osu!stable work on the playfield too."))}
            ${line("info", "history", t("A short tutorial explains each page. You start it in Settings, About."))}
          </ul>
          <fieldset class="nl-pick">
            <legend>${t("Which interface do you want?")}</legend>
            ${design("new", t("New design"), NEW)}
            ${design("classic", t("Classic"), OLD)}
          </fieldset>
          <p class="nl-note">${t("You can change this at any time in Settings, Appearance.")}</p>
          <div class="nl-foot">
            <label class="sounds-ask"><input type="checkbox" role="switch"${store.prefs.clickSoundsAsked && !store.prefs.clickSounds ? "" : " checked"} /><span>${t("Play SFX")}</span></label>
            <button class="btn btn-ghost" type="button" data-act="try">${icon("volume")}${t("Try it")}</button>
            <button class="btn btn-ghost" type="button" data-act="all">${t("Everything new")}</button>
            <button class="btn btn-primary" type="button" data-act="ok">${t("Let's go")}</button>
          </div>
        </div>
      </div>`;
    document.body.append(bd);
    const box = bd.querySelector<HTMLInputElement>(".sounds-ask input")!;
    const ok = bd.querySelector<HTMLButtonElement>('[data-act="ok"]')!;
    const foot = bd.querySelector(".nl-foot")!;
    const sync = (): void => {
      // the old design has no sounds
      const classic = bd.querySelector<HTMLInputElement>('[name="design"]:checked')!.value === "classic";
      foot.querySelectorAll<HTMLElement>('.sounds-ask, [data-act="try"]').forEach((el) => (el.style.visibility = classic ? "hidden" : ""));
    };
    bd.querySelectorAll('[name="design"]').forEach((r) => r.addEventListener("change", sync));
    setTimeout(() => ok.focus({ preventScroll: true }), 30);
    const sounds = (): void => setPrefs({ clickSoundsAsked: true, clickSounds: box.checked ? store.prefs.clickSounds || DEFAULT_PREFS.clickSounds : 0 });
    // they're on already, so the switch counts at once
    box.addEventListener("change", sounds);
    const finish = (): void => {
      document.removeEventListener("keydown", onKey, true);
      sounds();
      newLookDone();
      if (bd.querySelector<HTMLInputElement>('[name="design"]:checked')!.value === "classic") return void flushPrefs().finally(() => switchDesign("classic"));
      closeAnimated(bd);
      resolve();
    };
    const onKey = (e: KeyboardEvent): void => {
      // (the changelog over it has the key first)
      if (e.key !== "Escape" || bd.nextElementSibling?.matches(".modal-backdrop")) return;
      e.preventDefault();
      e.stopPropagation();
      finish();
    };
    document.addEventListener("keydown", onKey, true);
    ok.addEventListener("click", finish);
    bd.querySelector('[data-act="try"]')!.addEventListener("click", () => clickSound("button-select", DEFAULT_PREFS.clickSounds));
    bd.querySelector('[data-act="all"]')!.addEventListener("click", () => (news.length ? openChangelog(news) : openChangelog()));
  });
}
