/* sounds-ask.ts — the first start with sound effects (ui/click-sounds.ts) says that there are some and
 * lets you switch them off. Until then Fumen makes none, for somebody new and after an update alike. */
import { t } from "../lib/i18n";
import { DEFAULT_PREFS, setPrefs, store } from "../lib/store";
import { clickSound } from "../ui/click-sounds";
import { closeAnimated } from "../ui/controls";
import { icon } from "../ui/icons";

/** Asks once; done when it's answered. */
export function askClickSounds(): Promise<void> {
  if (store.prefs.clickSoundsAsked) return Promise.resolve();
  return new Promise((resolve) => {
    const bd = document.createElement("div");
    bd.className = "modal-backdrop dialog-backdrop";
    bd.innerHTML = `
      <div class="modal-panel dialog" role="dialog" aria-modal="true" aria-labelledby="sounds-title">
        <div class="dialog-title" id="sounds-title">${t("SFX")}</div>
        <div class="dialog-msg">${t("Fumen can play osu!lazer's sounds when you click, type or move the mouse onto something. You can change this and the volume in Settings, Listening.")}</div>
        <label class="sounds-ask"><span>${t("Play SFX")}</span><input type="checkbox" role="switch" checked /></label>
        <div class="dialog-actions">
          <button class="btn btn-ghost" type="button" data-act="try">${icon("volume")}${t("Try it")}</button>
          <button class="btn btn-primary" type="button" data-act="ok">${t("Continue")}</button>
        </div>
      </div>`;
    document.body.append(bd);
    const box = bd.querySelector<HTMLInputElement>("input")!;
    const ok = bd.querySelector<HTMLButtonElement>('[data-act="ok"]')!;
    setTimeout(() => ok.focus(), 30);
    const finish = (): void => {
      document.removeEventListener("keydown", onKey, true);
      setPrefs({ clickSoundsAsked: true, clickSounds: box.checked ? store.prefs.clickSounds || DEFAULT_PREFS.clickSounds : 0 });
      closeAnimated(bd);
      resolve();
    };
    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      finish();
    };
    document.addEventListener("keydown", onKey, true);
    ok.addEventListener("click", finish);
    bd.querySelector('[data-act="try"]')!.addEventListener("click", () => clickSound("button-select", DEFAULT_PREFS.clickSounds));
  });
}
