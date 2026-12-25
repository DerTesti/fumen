/* tours.ts — what each page in the toolbar says about itself the first time it's opened (ui/tour.ts shows it).
 *
 * They come by themselves only to who's new to Fumen (lib/first-start.ts); Settings, About starts them for anyone.
 * A tour comes up once its page has something to show, nothing else has the window, and nobody is doing
 * anything on the page yet; else it waits for the next time. It counts as seen when it's been gone through or
 * skipped (prefs toursSeen).
 *
 * What a page doesn't have is left out. So a step can also be one of a few ways to say something: the one
 * whose selector fits is the one that's shown. */
import { t } from "../lib/i18n";
import { goSection, type Route } from "../lib/router";
import { setPrefs, store } from "../lib/store";
import { toast } from "../ui/controls";
import { onPage, showTour, taken, type Step } from "../ui/tour";

export const TOUR_PAGES = ["home", "library", "history", "skills", "browse", "pools"] as const;
export type TourPage = (typeof TOUR_PAGES)[number];

export const TOURS: Record<TourPage, { ready: string; steps: Step[] }> = {
  home: {
    ready: ".home-stage .hero-text",
    steps: [
      {
        at: [".nav-brand", ".nav"],
        title: t("The pages"),
        text: t("Up here you switch between Fumen's pages. Each one explains itself like this the first time you open it."),
      },
      {
        at: [".side-search", ".tb-tools", ".side-play"],
        title: t("On every page"),
        text: t("Search your library, add beatmaps, tidy up, change the settings or start osu!."),
      },
      {
        at: [".home-stage .hero-text:has(.home-acc)"],
        title: t("Your last play"),
        text: t("How it went, next to your best. From here you open the score or the set, or listen to the song."),
      },
      {
        at: [".home-stage .hero-text[data-set]:not(:has(.home-acc))"],
        title: t("Where to go on"),
        text: t("The set you played last, or the newest one. Listen to it or open it from here."),
      },
      {
        at: [".home-stage .hero-spread"],
        title: t("The set's difficulties"),
        text: t("Each bar down here is a difficulty, in the colour of its stars. Click one and you're right there."),
      },
      {
        at: [".home-stage .wk"],
        title: t("This week"),
        text: t("A lane for each day, a note for each play. The colour is the map's star rating: blue and green are easy, red is hard, purple and black are the hardest."),
      },
      {
        at: ['.home-view [data-tile="session"]'],
        title: t("This session"),
        text: t("What you've passed since your last break of an hour. Click a play and you see its score."),
      },
    ],
  },
  library: {
    ready: ".lib-body .vrow",
    steps: [
      {
        at: [".lib-body .card:has(.tl-grade)"],
        title: t("A set"),
        text: t("The coloured edge is its difficulties, from easy to hard. The letter is your best grade on it."),
      },
      {
        at: [".lib-body:not(:has(.tl-grade)) .card"],
        title: t("A set"),
        text: t("The coloured edge is its difficulties, from easy to hard."),
      },
      {
        at: [".lib-body .lrow-set"],
        title: t("A set"),
        text: t("The coloured ticks are its difficulties, from easy to hard. Click the row to open them out."),
      },
      {
        at: [".lib-toolbar"],
        title: t("Filters"),
        text: t("Narrow the list down by ruleset and stars, and osu!mania by keys too. Filters has the map's status and whether you've played it."),
      },
      {
        at: [".side-search"],
        title: t("The search can do more"),
        text: t("Try sr>5, keys=7 or bpm>=180. Click into the empty field and it shows you more like that."),
      },
      {
        at: [".lib-head-tools"],
        title: t("Order and view"),
        text: t("Sort the sets, jump to a part of the list and pick how big the covers are."),
      },
      {
        at: [".dock"],
        title: t("Collections"),
        text: t("The plus makes a new one. To put a set into it, just drag it there."),
      },
      {
        at: [".lib-dock"],
        title: t("Collections"),
        text: t("They're behind this button. To put a set into one, just drag it there."),
      },
    ],
  },
  history: {
    ready: ".hist-figures .figure",
    steps: [
      {
        at: [".hist-figures", ".hist-grades"],
        title: t("Your numbers"),
        text: t("Below them are your grades. The wider a piece, the more often you got that one."),
      },
      {
        at: [".hist-activity"],
        title: t("Activity"),
        text: t("A square for each day. The stronger its colour, the more you played."),
      },
      {
        at: [".hist-tabs"],
        title: t("Five views"),
        text: t("Your latest plays, your week, your top plays, what you play most, and your heart rate if you wear a monitor."),
      },
      {
        at: [".hist-login"],
        title: t("More plays with osu!"),
        text: t("Log in with osu! and the scores from your other computers show up here too."),
      },
    ],
  },
  skills: {
    ready: ".skills-list .skill",
    steps: [
      {
        at: [".skill-overall .skill-top"],
        title: t("Your skill"),
        text: t("The number comes from your best passes, and Overall sums up all skills. The i at the top right has the details."),
      },
      {
        at: [".skills-list"],
        title: t("The bars compare"),
        text: t("The full bar is your strongest skill. The others show how close they come to it. It isn't progress towards a goal."),
      },
      {
        at: [".skills-radar:has(.then)"],
        title: t("All at a glance"),
        text: t("The further out, the better. The dashed line is where you were 90 days ago."),
      },
      {
        at: [".skills-radar:not(:has(.then))"],
        title: t("All at a glance"),
        text: t("The further out, the better."),
      },
      {
        at: [".skill:not(.skill-overall, .empty) .skill-top"],
        title: t("What's behind it"),
        text: t("Click a row and you see the plays that carry the skill. The button at its right shows how it grew."),
      },
      {
        at: [".skills-body .goals"],
        title: t("Goals"),
        text: t("Set yourself one, like a skill, an accuracy or a rank. Fumen shows you how far you are."),
      },
      {
        at: [".practice > .practice-head", ".practice .practice-group"],
        title: t("Practice next"),
        text: t("Maps a little above your level, in the skills you're weakest at."),
      },
    ],
  },
  browse: {
    ready: ".br-set, .br-online",
    steps: [
      {
        at: [".br-toolbar"],
        title: t("Find new maps"),
        text: t("Search by title, artist or mapper. The filters narrow it down, by stars for example."),
      },
      {
        at: [".br-row"],
        title: t("Listen first"),
        text: t("Point at a set and you can play a preview of it. Click it and you see all its difficulties."),
      },
      {
        at: [".br-add"],
        title: t("Into your library"),
        text: t("Downloads the set and puts it into osu! for you."),
      },
      {
        at: [".br-online"],
        title: t("The online features are off"),
        text: t("Searching and downloading need them. You can turn them on here, or later in Settings, About."),
      },
    ],
  },
  pools: {
    ready: '.pools-view .view-head [data-act="new"]',
    steps: [
      {
        at: ['.pools-view .view-head [data-act="new"]'],
        title: t("Make a pool"),
        text: t("A pool has slots like NM1 or HD2. You fill them from your library or with maps from osu!."),
      },
      {
        at: [".pool-card"],
        title: t("Your pools"),
        text: t("Click one for its slots, its matches and how each player did."),
      },
      {
        at: [".pools-view .match-rows"],
        title: t("Matches"),
        text: t("Link a match to its osu! room and the results come in while it's played."),
      },
      {
        at: ['.pools-view .view-head [data-act="overlay"]'],
        title: t("For the stream"),
        text: t("An overlay for OBS: who plays, the points, and which map is on."),
      },
    ],
  },
};

export const tourName: Record<TourPage, string> = {
  home: t("Home"),
  library: t("Library"),
  history: t("History"),
  skills: t("Skills"),
  browse: t("Browse"),
  pools: t("Tournament"),
};

/** ms a page gets to come in (ui/motion.ts) before it explains itself */
const SETTLE = 900;

/** the start's own dialogs are over (main.ts) */
let begun = false;
/** the page that's open, if it has a tour */
let here: TourPage | null = null;
let leave: (() => void) | null = null;
let timer = 0;
let hands: AbortController | null = null;

export function beginTours(): void {
  begun = true;
}

/** Another page came up: a tour that runs ends with its page, and this one gets its own. */
export function tourOf(route: Route): void {
  // a pool or a match has a page of its own
  const own = route.name === "pools" && (route.id || route.match);
  here = own ? null : (TOUR_PAGES.find((p) => p === route.name) ?? null);
  leave?.();
  rest();
  if (here && !store.prefs.toursSeen.includes(here)) wait(here);
}

function rest(): void {
  clearInterval(timer);
  hands?.abort();
}

/** Something else has the window, it's in the background, or somebody is typing. */
const busy = (): boolean => !document.hasFocus() || taken() || !!document.querySelector("body > .menu") || !!document.activeElement?.matches("input, textarea");

function wait(page: TourPage): void {
  rest();
  const since = performance.now();
  // who's already doing something on the page isn't stopped: the next time, then
  hands = new AbortController();
  const started = (e: Event): void => {
    if ((e.target as Element).closest?.(".main, .side-search")) rest();
  };
  for (const type of ["pointerdown", "wheel", "keydown"]) window.addEventListener(type, started, { capture: true, passive: true, signal: hands.signal });
  timer = window.setInterval(() => {
    if (!begun || performance.now() - since < SETTLE || busy() || !onPage(TOURS[page].ready)) return;
    rest();
    leave = showTour(TOURS[page].steps, (how) => {
      leave = null;
      if (how !== "left") return seen(page, how === "skipped");
      // a dialog came over it: from the start once that's gone
      if (here === page) wait(page);
    });
  }, 250);
}

function seen(page: TourPage, skipped: boolean): void {
  setPrefs({ toursSeen: [...store.prefs.toursSeen, page] });
  if (!skipped) return;
  const others = TOUR_PAGES.some((p) => !store.prefs.toursSeen.includes(p));
  toast(t("You can start the tutorial again in Settings, About."), {
    timeout: 7000,
    action: others ? { label: t("Skip all"), run: () => setPrefs({ toursSeen: [...TOUR_PAGES] }) } : undefined,
  });
}

/** From Settings: one page's tour, or all of them. Goes to the page, or home. */
export function tourAgain(page?: TourPage): void {
  setPrefs({ toursSeen: page ? store.prefs.toursSeen.filter((p) => p !== page) : [] });
  goSection({ name: page ?? "home" });
}
