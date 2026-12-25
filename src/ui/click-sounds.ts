/* click-sounds.ts — osu!lazer's sounds in the app, each where lazer has it: buttons, the toolbar, side
 * menus, tabs, switches, menus, dialogs, notes in the corner, sliders, rulesets, typing, and what the
 * mouse moves onto. Where they come from and their licence: src/assets/sounds/README.md. How loud is in Settings,
 * Listening; 0 is off. They wait until the first start has asked (views/sounds-ask.ts); the one after the update
 * to 1.6 comes with them, and its window turns them off (views/new-look.ts).
 *
 * Nearly all of it is told from here by looking at what's clicked and what comes up, so the pages needn't
 * know about it. Only what can't be seen that way calls `clickSound` itself (menus, going back, the volume,
 * a finished import, a picture saved, a goal reached).
 *
 * They have an audio context of their own, so neither the visualizer nor the equaliser hears them. It
 * rests when there was no sound for a while. */

const FILES = import.meta.glob<string>("../assets/sounds/*.ogg", { query: "?url&no-inline", import: "default", eager: true });

export type ClickSound =
  | `button-${"hover" | "select"}`
  | `button-sidebar-${"hover" | "select"}`
  | `toolbar-${"hover" | "select"}`
  | `default-${"hover" | "select" | "select-disabled"}`
  | "tabselect-select"
  | `check-${"on" | "off"}`
  | `dropdown-${"open" | "close"}`
  | `menu-${"open" | "close" | "open-select"}`
  | `dialog-${"pop-in" | "pop-out" | "ok-select" | "cancel-select" | "dangerous-select"}`
  | `${"wave" | "overlay" | "overlay-big"}-pop-${"in" | "out"}`
  | "settings-pop-in"
  | `notification-${"default" | "done" | "error" | "cancel" | "mention" | "friend-online" | "friend-offline"}`
  | `ruleset-select-${"osu" | "taiko" | "fruits" | "mania"}`
  | "notch-tick"
  | `osd-${"on" | "off"}`
  | "item-swap"
  | "screen-back"
  | `key-${"press-1" | "press-2" | "press-3" | "press-4" | "caps" | "delete" | "confirm" | "movement" | "invalid"}`
  | `select-${"char" | "word" | "all"}`
  | "deselect"
  | "shutter"
  | "bss-complete";

const SWITCHES = "input[type=checkbox], input[type=radio]";
const TABS = ".seg-tabs button, .seg-pill button, [role=tab]";
const BUTTONS = "button, a[href], summary, [role=button], [role=menuitem], [role=menuitemradio], [role=option]";
/** where a click picks a ruleset: data-mode is its number there */
const RULESETS = ".lib-modes [data-mode], .hist-modes [data-mode], .pool-modes [data-mode]";
const RULESET = ["osu", "taiko", "fruits", "mania"] as const;
const SIDE = ".settings-nav, .dock";
const BIG_BUTTONS = ".btn, .pb-play, .card-play";
/** the dialogs as big as a page: they come up like lazer's overlays */
const BIG_DIALOGS = ".imp-backdrop, .dw-backdrop, .he-backdrop";

/** how loud moving onto something is, next to clicking it */
const HOVER = 0.7;
/** ms between two of those at least, and between a slider's ticks */
const HOVER_GAP = 30;
const TICK_GAP = 30;
/** ms without a sound until the audio device is let go */
const REST = 20_000;

/** what a click makes instead of its button's sound */
const INSTEAD = new Set<ClickSound>(["dropdown-open", "dropdown-close", "menu-open", "menu-close", "screen-back", "osd-on", "osd-off"]);
/** what a note in the corner is about has its own sound already */
const SPECIAL = new Set<ClickSound>(["shutter", "bss-complete", "notification-mention"]);

/** how loud they are, 0 to 1; silent until the app has started */
let loudness = (): number => 0;
let ctx: AudioContext | null = null;
let rest = 0;
const buffers = new Map<string, Promise<AudioBuffer | null>>();
/** when the last one of each of these kinds was */
const played = { instead: -1000, special: -1000, pick: -1000, tick: -1000 };

function buffer(ctx: AudioContext, file: string): Promise<AudioBuffer | null> {
  let b = buffers.get(file);
  if (!b) {
    b = fetch(FILES[file])
      .then((r) => r.arrayBuffer())
      .then((bytes) => ctx.decodeAudioData(bytes))
      .catch(() => null);
    buffers.set(file, b);
  }
  return b;
}

/** The audio device, with all of the sounds loaded, so none is late the first time. */
function device(): AudioContext {
  if (!ctx) {
    ctx = new AudioContext({ latencyHint: "interactive" });
    for (const file of Object.keys(FILES)) void buffer(ctx, file);
  }
  clearTimeout(rest);
  rest = window.setTimeout(() => void ctx?.suspend(), REST);
  return ctx;
}

/** Ahead of sounds that have to be on time. */
export function wakeSounds(volume = loudness()): void {
  if (volume > 0) void device().resume();
}

/** Plays one, as loud as the settings say unless told otherwise, `higher` by that part of its pitch. */
export function clickSound(sound: ClickSound, volume = loudness(), higher = 0): void {
  if (!(volume > 0)) return;
  const now = performance.now();
  // picking something closes its menu: that's one sound
  if ((sound === "menu-close" || sound === "dropdown-close") && now - played.pick < 80) return;
  if (sound === "notch-tick") {
    if (now - played.tick < TICK_GAP) return;
    played.tick = now;
  }
  if (sound === "menu-open-select") played.pick = now;
  if (INSTEAD.has(sound)) played.instead = now;
  if (SPECIAL.has(sound)) played.special = now;
  const c = device();
  const awake = c.state === "running" ? null : c.resume();
  void Promise.all([buffer(c, `../assets/sounds/${sound}.ogg`), awake]).then(
    ([b]) => {
      if (!b) return;
      const src = c.createBufferSource();
      const gain = c.createGain();
      src.buffer = b;
      // never quite the same twice, as in lazer
      src.playbackRate.value = 0.99 + Math.random() * 0.02 + higher;
      gain.gain.value = volume ** 2;
      src.connect(gain).connect(c.destination);
      src.start();
    },
    () => {},
  );
}

/** A slider's tick, the higher the further up it is (`at`, 0 to 1), by `reach` at the top. Right at either
 * end it's a low one instead, so you hear that it stops there (lazer's OsuSliderBar). */
export function sliderSound(at: number, volume = loudness(), reach = 0.2): void {
  const end = at <= 0 || at >= 1;
  // that one always comes, however soon after the last tick: nothing follows it that could make up for it
  if (end) played.tick = -1000;
  clickSound("notch-tick", volume, at * reach - (end ? 0.5 : 0));
}

/** The same for one of the page's own sliders. Those for stars have no top (10+ is everything above),
 * so they only tick. */
export function rangeSound(el: HTMLInputElement, volume = loudness()): void {
  if (el.closest(".stars, .sr-range")) return clickSound("notch-tick", volume);
  sliderSound((+el.value - +el.min) / (+el.max - +el.min || 1), volume);
}

/** The same for what happens by itself: not while you're in another window, in osu! above all. */
export function noteSound(sound: ClickSound): void {
  if (document.hasFocus()) clickSound(sound);
}

function soundOf(el: Element): ClickSound | null {
  const box = el.closest<HTMLInputElement>(SWITCHES);
  if (box) return box.checked ? "check-on" : "check-off";
  // a label clicks its switch next, and that has the sound
  if (el.closest("label")?.querySelector(SWITCHES)) return null;
  if (el.closest(".toast") && !el.closest("button")) return "notification-cancel";
  const ruleset = RULESET[Number(el.closest<HTMLElement>(RULESETS)?.dataset.mode ?? -1)];
  if (ruleset) return `ruleset-select-${ruleset}`;
  const button = el.closest(BUTTONS);
  if (button?.closest(SIDE)) return "button-sidebar-select";
  if (el.closest(TABS)) return "tabselect-select";
  if (button?.closest(".toolbar")) return "toolbar-select";
  if (button?.matches(".modal-backdrop .btn")) {
    if (button.matches(".btn-danger")) return "dialog-dangerous-select";
    if (button.matches(".btn-primary")) return "dialog-ok-select";
    if (button.matches(".dialog-actions .btn-ghost")) return "dialog-cancel-select";
  }
  if (button?.matches(BIG_BUTTONS)) return "button-select";
  return button || getComputedStyle(el).cursor === "pointer" ? "default-select" : null;
}

function initClicks(): void {
  // seen before the click does anything, played after: by then a menu may have had its own sound
  document.addEventListener(
    "click",
    (e) => {
      const target = e.target as Element;
      if ((!e.isTrusted && !target.matches?.(SWITCHES)) || !(loudness() > 0)) return;
      if (target.closest(".menu")) {
        if (target.closest(BUTTONS)) clickSound("menu-open-select");
        return;
      }
      const sound = soundOf(target);
      const at = performance.now();
      if (sound) setTimeout(() => played.instead < at && clickSound(sound));
      if (target.closest('[data-nav="settings"]')) clickSound("settings-pop-in");
    },
    true,
  );
  document.addEventListener(
    "pointerdown",
    (e) => {
      // a click on something that's off never comes, but the press does
      // (to what is under it, when it lets the mouse through)
      if (e.button !== 0) return;
      const under = (el: Element): boolean => {
        const r = el.getBoundingClientRect();
        return e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
      };
      const target = e.target as Element;
      if (target.matches(":disabled") || (!clickable(target) && [...target.querySelectorAll("button:disabled, input:disabled")].some(under))) clickSound("default-select-disabled");
    },
    true,
  );
  // (the slider for these sounds ticks by itself, as loud as it's set to)
  document.addEventListener("input", (e) => (e.target as Element).matches("input[type=range]:not([data-click-sounds])") && rangeSound(e.target as HTMLInputElement), true);
  document.addEventListener("drop", (e) => {
    // taken by what it was dropped on
    if (e.defaultPrevented) clickSound("item-swap");
  });
}

const textField = (el: EventTarget | null): el is HTMLInputElement | HTMLTextAreaElement =>
  el instanceof HTMLTextAreaElement || (el instanceof HTMLInputElement && /^(text|search|url|password|email|tel|number)$/.test(el.type));

/** Typing, as lazer's text boxes do it (OsuTextBox). */
function initTyping(): void {
  let at = 0;
  const key = (sound: ClickSound, higher = 0): void => {
    const now = performance.now();
    if (now - at < 15) return;
    at = now;
    clickSound(sound, loudness(), higher);
  };
  document.addEventListener(
    "input",
    (e) => {
      const { inputType, data } = e as InputEvent;
      if (!e.isTrusted || !inputType || !textField(e.target)) return;
      if (inputType.startsWith("delete")) return key("key-delete");
      key(data && data !== data.toLowerCase() ? "key-caps" : `key-press-${(1 + Math.floor(Math.random() * 4)) as 1 | 2 | 3 | 4}`);
    },
    true,
  );
  document.addEventListener(
    "keydown",
    (e) => {
      const el = e.target;
      if (e.isComposing || !textField(el)) return;
      if (e.key === "Enter") {
        if (!e.repeat && el instanceof HTMLInputElement) key("key-confirm");
        return;
      }
      if (e.key.length !== 1 || e.ctrlKey || e.metaKey) return;
      // it won't get in: the field is full, or it's for numbers
      const full = el.maxLength > 0 && el.value.length >= el.maxLength && el.selectionStart === el.selectionEnd;
      if (full || (el.type === "number" && !/[\d.,+\-e]/i.test(e.key))) key("key-invalid");
    },
    true,
  );

  // the caret and what's marked, as they were
  let was: { el: Element; value: string; from: number; to: number } | null = null;
  const read = (el: HTMLInputElement | HTMLTextAreaElement): typeof was => ({ el, value: el.value, from: el.selectionStart ?? 0, to: el.selectionEnd ?? 0 });
  document.addEventListener("focusin", () => (was = null));
  document.addEventListener("selectionchange", () => {
    const el = document.activeElement;
    if (!textField(el) || el.selectionStart === null) return;
    const old = was;
    const now = (was = read(el))!;
    // just come in, or it moved because the text did
    if (!old || old.el !== el || old.value !== now.value || (old.from === now.from && old.to === now.to)) return;
    const marked = now.to - now.from;
    const before = old.to - old.from;
    if (!marked) return key(before ? "deselect" : "key-movement");
    if (marked === now.value.length && marked > 1) return key("select-all");
    if (Math.abs(marked - before) > 1) return key("select-word");
    key("select-char", (marked / now.value.length) * 0.15);
  });
}

/** What a click there would be on, if anything: a button, or the whole of what has the hand cursor. */
function clickable(el: Element): Element | null {
  const button = el.closest(`${SWITCHES}, ${BUTTONS}`) ?? el.closest("label:has(input)");
  if (button) return button.matches(":disabled, :has(> input:disabled)") ? null : button;
  if (getComputedStyle(el).cursor !== "pointer") return null;
  let top = el;
  while (top.parentElement && getComputedStyle(top.parentElement).cursor === "pointer") top = top.parentElement;
  return top;
}

function hoverOf(el: Element): ClickSound {
  if (el.closest(".toolbar")) return "toolbar-hover";
  if (el.closest(SIDE)) return "button-sidebar-hover";
  return el.matches(BIG_BUTTONS) ? "button-hover" : "default-hover";
}

function initHover(): void {
  let on: Element | null = null;
  let x = -1;
  let y = -1;
  let at = 0;
  document.addEventListener(
    "pointerover",
    (e) => {
      // what scrolls past a mouse at rest, or comes up under it, makes no sound
      const moved = e.clientX !== x || e.clientY !== y;
      x = e.clientX;
      y = e.clientY;
      const was = on;
      on = clickable(e.target as Element);
      if (!on || on === was || !moved || e.pointerType !== "mouse" || e.buttons) return;
      // from a button on a tile back to the tile: it's been there
      if (was && on.contains(was)) return;
      // (without a click so far the window may not play anything yet)
      if (!(loudness() > 0) || !document.hasFocus() || !navigator.userActivation.hasBeenActive) return;
      const now = performance.now();
      if (now - at < HOVER_GAP) return;
      at = now;
      clickSound(hoverOf(on), loudness() * HOVER);
    },
    true,
  );
  document.addEventListener("pointermove", (e) => void ((x = e.clientX), (y = e.clientY)), { capture: true, passive: true });
}

/** Dialogs, notes in the corner and the fullscreen player, as they come up and go. */
function initComings(): void {
  const noted = (toast: Element): void => {
    if (performance.now() - played.special < 200) return;
    noteSound(toast.matches(".toast-danger") ? "notification-error" : toast.matches(".toast-success") ? "notification-done" : "notification-default");
  };
  const notes = new MutationObserver((records) => {
    for (const r of records) for (const n of r.addedNodes) if (n instanceof Element && n.matches(".toast")) noted(n);
  });
  const open = new Set<Element>();
  const gone = (el: Element): void => {
    if (open.delete(el)) noteSound(el.matches(BIG_DIALOGS) ? "wave-pop-out" : "dialog-pop-out");
  };
  const closing = new MutationObserver((records) => {
    for (const r of records) if ((r.target as Element).classList.contains("closing")) gone(r.target as Element);
  });
  let full = document.body.classList.contains("fs-open");
  new MutationObserver((records) => {
    for (const r of records) {
      for (const n of r.addedNodes) {
        if (!(n instanceof Element)) continue;
        if (n.matches(".toast-host")) {
          notes.observe(n, { childList: true });
          for (const toast of n.children) noted(toast);
        } else if (n.matches(".modal-backdrop")) {
          open.add(n);
          closing.observe(n, { attributes: true, attributeFilter: ["class"] });
          noteSound(n.matches(BIG_DIALOGS) ? "wave-pop-in" : "dialog-pop-in");
        }
      }
      for (const n of r.removedNodes) if (n instanceof Element) gone(n);
    }
    const now = document.body.classList.contains("fs-open");
    if (now !== full) noteSound(now ? "overlay-big-pop-in" : "overlay-big-pop-out");
    full = now;
  }).observe(document.body, { childList: true, attributes: true, attributeFilter: ["class"] });
}

/** `volume`: how loud they are now, 0 to 1. */
export function initClickSounds(volume: () => number): void {
  loudness = volume;
  initClicks();
  initTyping();
  initHover();
  initComings();
}
