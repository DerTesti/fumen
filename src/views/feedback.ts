/* feedback.ts: tell Fumen's maker something, from the button in the toolbar. What's written, the pictures and
 * the details listed under "What's sent along" go to fumen.dertesti.dev and from there to the maker on
 * Discord (src-tauri/src/feedback.rs, site/server.mjs). Nothing leaves before Send, and a picture of the
 * page is only taken when it's switched on. */
import { getVersion } from "@tauri-apps/api/app";
import { api, asApiError, isLinux, isMac, isTauri } from "../lib/api";
import { needOnline } from "../lib/consent";
import { recentErrors } from "../lib/error-log";
import { displayArtist, displayTitle, esc } from "../lib/format";
import { lang, t } from "../lib/i18n";
import { current } from "../lib/router";
import { setPrefs, store } from "../lib/store";
import { attachSegIndicator, closeAnimated, closeMenus, toast } from "../ui/controls";
import { icon } from "../ui/icons";
import { showTour, taken } from "../ui/tour";

type Kind = "bug" | "idea" | "other";
interface Picture {
  blob: Blob;
  url: string;
  /** the one of Fumen's page, from the switch */
  page: boolean;
}

/** what one piece of feedback may hold (the site keeps to the same: site/server.mjs, FEEDBACK) */
const MAX_TEXT = 2000;
const MAX_PICTURES = 4;
const MAX_BYTES = 1.8 * 1024 * 1024;
/** px a picture's longer side has at most */
const MAX_SIDE = 2200;

/** what was written and not sent, for when the window opens again */
let draft: { kind: Kind; text: string; contact: string | null } = { kind: "bug", text: "", contact: null };
let open = false;

// ── pictures ───────────────────────────────────────────────────────────────

/** As a JPEG of a sane size. Drawn anew, so a photo's place and date stay behind. */
async function prepare(file: Blob): Promise<Blob> {
  const image = await createImageBitmap(file);
  let scale = Math.min(1, MAX_SIDE / Math.max(image.width, image.height));
  try {
    for (let quality = 0.88; ; quality -= 0.14) {
      if (quality < 0.5) {
        quality = 0.74;
        scale *= 0.7;
      }
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(image.width * scale));
      canvas.height = Math.max(1, Math.round(image.height * scale));
      const ctx = canvas.getContext("2d")!;
      // what's see-through would turn black
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
      const out = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/jpeg", quality));
      if (!out) throw new Error("no picture");
      if (out.size <= MAX_BYTES) return out;
    }
  } finally {
    image.close();
  }
}

const base64 = (b: Blob): Promise<string> =>
  new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(",")[1] ?? "");
    r.onerror = () => reject(r.error);
    r.readAsDataURL(b);
  });

// ── what's sent along ──────────────────────────────────────────────────────

/** the page behind the window, and the map on it */
function pageName(): string {
  const r = current();
  const set = r.name === "set" ? store.snap?.sets.find((s) => s.id === r.id) : undefined;
  if (set) return `set: ${displayArtist(set, false)} - ${displayTitle(set, false)}`;
  return "section" in r && r.section ? `${r.name}, ${r.section}` : "tab" in r && r.tab ? `${r.name}, ${r.tab}` : r.name;
}

async function systemName(): Promise<string> {
  if (isMac) return "macOS";
  if (isLinux) return "Linux";
  type High = { getHighEntropyValues?: (k: string[]) => Promise<{ platformVersion?: string }> };
  const v = await (navigator as { userAgentData?: High }).userAgentData?.getHighEntropyValues?.(["platformVersion"]).catch(() => null);
  const major = parseInt(v?.platformVersion ?? "");
  // Windows 11 calls itself 13 and up there
  return Number.isFinite(major) && major > 0 ? `Windows ${major >= 13 ? 11 : 10}` : "Windows";
}

function graphicsCard(): string | null {
  const gl = document.createElement("canvas").getContext("webgl");
  const info = gl?.getExtension("WEBGL_debug_renderer_info");
  const name = gl && info ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) : null;
  gl?.getExtension("WEBGL_lose_context")?.loseContext();
  // "ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 (0x00002504) Direct3D11 …)": the card's name is enough
  return name && (/^ANGLE \([^,]+, (.+?)(?: \(0x| Direct3D| vs_|,|\)$)/.exec(name)?.[1] ?? name);
}

/** Label and value, in English: they're for the maker. */
async function details(): Promise<[string, string][]> {
  const p = store.prefs;
  const st = store.status;
  const out: [string, string | null | undefined][] = [
    ["Page", pageName()],
    ["System", await systemName()],
    ["Version", isTauri ? await getVersion().catch(() => null) : null],
    ["Design", document.querySelector(".toolbar") ? "new" : "classic"],
    ["Language", lang],
    ["Window", `${innerWidth} x ${innerHeight} at ${Math.round(devicePixelRatio * 100)} %`],
    ["Webview", /Edg\/([\d.]+)/.exec(navigator.userAgent)?.[1]],
    ["Graphics", graphicsCard()],
    ["CPU threads", String(navigator.hardwareConcurrency || "")],
    ["Theme", `${p.theme}, colours: ${p.accentMode}`],
    ["Library", st?.counts ? `${st.counts.sets} sets, ${st.counts.maps} difficulties, ${st.counts.scores} scores` : "none yet"],
    ["Games found", [st?.install && "osu!lazer", st?.stable?.install && "osu!stable"].filter(Boolean).join(", ") || "none"],
    ["Follows osu! (tosu)", p.followOsu ? "on" : "off"],
    ["OBS", p.obs?.serve || p.obs?.connect ? "on" : "off"],
    ...(isLinux ? await api.systemInfo().catch(() => []) : []),
  ];
  return out.filter((x): x is [string, string] => !!x[1]);
}

// ── the window ─────────────────────────────────────────────────────────────

export function openFeedback(): void {
  if (open) return;
  open = true;
  closeMenus(true);
  const pictures: Picture[] = [];
  let rows: [string, string][] = [];
  const errors = recentErrors();
  let sending = false;

  const bd = document.createElement("div");
  bd.className = "modal-backdrop dialog-backdrop";
  bd.innerHTML = `
    <div class="modal-panel dialog feedback" role="dialog" aria-modal="true" aria-labelledby="feedback-title">
      <button class="icon-btn modal-close" type="button" data-act="cancel" aria-label="${t("Close")}">${icon("x")}</button>
      <div class="dialog-title" id="feedback-title">${t("Feedback")}</div>
      <div class="dialog-msg">${t("Something broken, an idea, or just something you like? It goes straight to Fumen's maker on Discord.")}</div>
      <div class="seg-pill fb-kinds" role="radiogroup" aria-label="${t("What it's about")}">
        <button type="button" role="radio" data-kind="bug">${t("Something's broken")}</button>
        <button type="button" role="radio" data-kind="idea">${t("Idea")}</button>
        <button type="button" role="radio" data-kind="other">${t("Something else")}</button>
      </div>
      <textarea class="fb-text" rows="6" maxlength="${MAX_TEXT}" aria-label="${t("Your feedback")}"></textarea>
      ${
        // the picture comes from Windows' webview (src-tauri/src/feedback.rs)
        isMac || isLinux
          ? ""
          : `<label class="sounds-ask fb-page"><span>${t("Attach a screenshot of this page")}<small>${t("Only Fumen, without this window. You see it here before you send it.")}</small></span><input type="checkbox" role="switch" /></label>`
      }
      <div class="fb-pics"></div>
      <label class="fb-contact"><span>${t("Who you are, if you'd like an answer")}</span><input class="field" type="text" maxlength="80" spellcheck="false" autocomplete="off" placeholder="${t("Your name on Discord or osu! (optional)")}" /></label>
      <details class="fb-more"><summary>${icon("chevron-right")}<span>${t("What's sent along")}</span></summary><dl></dl></details>
      <div class="dialog-actions">
        <button class="btn btn-ghost" type="button" data-act="cancel">${t("Cancel")}</button>
        <button class="btn btn-primary" type="button" data-act="send">${t("Send")}</button>
      </div>
      <input type="file" accept="image/png,image/jpeg,image/webp" multiple hidden />
    </div>`;
  const $ = <T extends HTMLElement>(sel: string): T => bd.querySelector<T>(sel)!;
  const kinds = $(".fb-kinds");
  const text = $<HTMLTextAreaElement>(".fb-text");
  const contact = $<HTMLInputElement>(".fb-contact input");
  const pageSwitch = bd.querySelector<HTMLInputElement>(".fb-page input");
  const pics = $(".fb-pics");
  const files = $<HTMLInputElement>('input[type="file"]');
  const send = $<HTMLButtonElement>('[data-act="send"]');

  const setKind = (k: Kind): void => {
    draft.kind = k;
    kinds.querySelectorAll<HTMLElement>("[data-kind]").forEach((b) => {
      b.classList.toggle("active", b.dataset.kind === k);
      b.setAttribute("aria-checked", String(b.dataset.kind === k));
    });
    text.placeholder = k === "bug" ? t("What did you do, and what happened instead of what you expected?") : k === "idea" ? t("What should Fumen be able to do?") : t("Write anything.");
  };
  const sync = (): void => {
    send.disabled = sending || !text.value.trim();
  };

  function drawPictures(): void {
    pics.replaceChildren(
      ...pictures.map((p, i) => {
        const el = document.createElement("div");
        el.className = "fb-pic";
        el.innerHTML = `<img alt="" /><button class="icon-btn sm" type="button" data-drop="${i}" aria-label="${t("Remove this picture")}">${icon("x")}</button>`;
        el.querySelector("img")!.src = p.url;
        return el;
      }),
    );
    if (pictures.length < MAX_PICTURES) {
      const b = document.createElement("button");
      b.className = "fb-add";
      b.type = "button";
      b.dataset.act = "add";
      b.innerHTML = `${icon("plus")}<span></span>`;
      b.querySelector("span")!.textContent = pictures.length ? t("Another picture") : t("Add your own pictures, or paste them");
      pics.append(b);
    }
    if (pageSwitch) pageSwitch.checked = pictures.some((p) => p.page);
  }
  function drop(i: number): void {
    const [gone] = pictures.splice(i, 1);
    if (gone) URL.revokeObjectURL(gone.url);
    drawPictures();
  }
  async function add(list: Iterable<Blob>, page = false): Promise<void> {
    for (const file of list) {
      if (!file.type.startsWith("image/")) continue;
      if (pictures.length >= MAX_PICTURES) {
        toast(t("Up to {n} pictures fit.", { n: MAX_PICTURES }));
        break;
      }
      try {
        const blob = await prepare(file);
        const p = { blob, url: URL.createObjectURL(blob), page };
        if (page) pictures.unshift(p);
        else pictures.push(p);
      } catch {
        toast(t("That picture can't be read."), { kind: "danger" });
      }
    }
    drawPictures();
  }
  /** Fumen's page as it is behind this window: the window steps aside for a moment. */
  async function shoot(): Promise<void> {
    pageSwitch!.disabled = true;
    const aside = [bd, ...document.querySelectorAll<HTMLElement>(".toast-host")];
    aside.forEach((el) => (el.style.visibility = "hidden"));
    try {
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      const png = await api.pagePicture();
      aside.forEach((el) => (el.style.visibility = ""));
      await add([new Blob([png], { type: "image/png" })], true);
    } catch (e) {
      toast(asApiError(e).message, { kind: "danger" });
      drawPictures();
    } finally {
      aside.forEach((el) => (el.style.visibility = ""));
      pageSwitch!.disabled = false;
    }
  }

  const close = (): void => {
    if (!open) return;
    open = false;
    document.removeEventListener("keydown", onKey, true);
    document.removeEventListener("paste", onPaste, true);
    closeAnimated(bd, () => pictures.forEach((p) => URL.revokeObjectURL(p.url)));
  };
  async function submit(): Promise<void> {
    if (sending || !text.value.trim()) return;
    sending = true;
    sync();
    try {
      // while the online features are off nothing of Fumen's goes online: their terms come first
      if (!(await needOnline())) return;
      send.textContent = t("Sending…");
      await api.sendFeedback({
        kind: draft.kind,
        text: text.value.trim(),
        contact: contact.value.trim(),
        data: rows,
        errors,
        images: await Promise.all(pictures.map((p) => base64(p.blob))),
      });
      draft = { kind: "bug", text: "", contact: contact.value };
      close();
      toast(t("Sent. Thank you!"), { kind: "success" });
    } catch (e) {
      toast(asApiError(e).message, { kind: "danger", timeout: 7000 });
    } finally {
      sending = false;
      send.textContent = t("Send");
      sync();
    }
  }

  // another window over this one (the terms) has the keys first
  const onTop = (): boolean => !bd.nextElementSibling?.matches(".modal-backdrop");
  const onKey = (e: KeyboardEvent): void => {
    if (!onTop()) return;
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      if (!sending) close();
    } else if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      e.stopPropagation();
      void submit();
    }
  };
  const onPaste = (e: ClipboardEvent): void => {
    const images = [...(e.clipboardData?.files ?? [])].filter((f) => f.type.startsWith("image/"));
    if (!images.length || !onTop()) return;
    e.preventDefault();
    e.stopPropagation();
    void add(images);
  };
  document.addEventListener("keydown", onKey, true);
  document.addEventListener("paste", onPaste, true);
  bd.addEventListener("dragover", (e) => e.preventDefault());
  bd.addEventListener("drop", (e) => {
    e.preventDefault();
    void add(e.dataTransfer?.files ?? []);
  });
  bd.addEventListener("click", (e) => {
    const el = e.target as Element;
    const kind = el.closest<HTMLElement>("[data-kind]")?.dataset.kind as Kind | undefined;
    if (kind) return setKind(kind);
    const at = el.closest<HTMLElement>("[data-drop]")?.dataset.drop;
    if (at !== undefined) return drop(Number(at));
    const act = el.closest<HTMLElement>("[data-act]")?.dataset.act;
    if (act === "cancel" && !sending) close();
    else if (act === "send") void submit();
    else if (act === "add") files.click();
  });
  files.addEventListener("change", () => {
    void add([...(files.files ?? [])]);
    files.value = "";
  });
  pageSwitch?.addEventListener("change", () => {
    if (pageSwitch.checked) return void shoot();
    drop(pictures.findIndex((p) => p.page));
  });
  text.addEventListener("input", () => {
    draft.text = text.value;
    sync();
  });
  contact.addEventListener("input", () => (draft.contact = contact.value));

  text.value = draft.text;
  contact.value = draft.contact ?? "";
  setKind(draft.kind);
  drawPictures();
  sync();
  document.body.append(bd);
  attachSegIndicator(kinds);
  setTimeout(() => text.focus(), 30);
  // logged in: the name is there to leave or to take out
  if (draft.contact === null)
    void api
      .osuAccount()
      .then((a) => a && draft.contact === null && !contact.value && (contact.value = `osu!: ${a.username}`))
      .catch(() => {});
  void details().then((d) => {
    rows = d;
    $(".fb-more dl").innerHTML =
      d.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join("") +
      (errors.length ? `<div class="fb-errors"><dt>Errors</dt><dd>${errors.map(esc).join("<br>")}</dd></div>` : "");
  });
}

/** Once, for who had Fumen before there was feedback: where it is. After the window about what's new. */
export async function feedbackNews(): Promise<void> {
  if (store.prefs.feedbackTold) return;
  // the window before it is still on its way out
  for (let i = 0; i < 20 && taken(); i++) await new Promise((r) => setTimeout(r, 60));
  if (taken()) return;
  await new Promise<void>((resolve) => {
    const shown = showTour(
      [{ at: ['.app [data-act="feedback"]'], title: t("New: feedback"), text: t("Something broken, or an idea? Click here and write it down, with a screenshot if you like. It goes straight to Fumen's maker on Discord.") }],
      (how) => {
        // something else came up over it: again at the next start
        if (how !== "left") setPrefs({ feedbackTold: true });
        resolve();
      },
    );
    if (!shown) resolve();
  });
}
