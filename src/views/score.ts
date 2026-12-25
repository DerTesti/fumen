/* score.ts — a play that just happened, looked at: the result against the best before it, where
 * the accuracy went (the song's density with the losses over it, the worst stretches with their
 * patterns), how the timing leaned, and what to do next (watch the replay, practise a stretch,
 * put the map in a collection, find similar ones). An osu!mania pass also says which skills it
 * raised and by how much (lib/skills). The other plays of the session sit below.
 *
 * The play comes from the replay lazer saved (src-tauri/src/live.rs); it's judged here the way
 * lazer judges it (lib/score-review), on the difficulty as the library has it. */
import { api, asApiError, thumbUrl } from "../lib/api";
import { duration, esc, fixed, num, pct, rankInfo, relativeTime, srChip } from "../lib/format";
import { isBest, playMods, rankNumber, sessionStart } from "../lib/live";
import { historyEvents, historyLoading, historyNow, loadHistory, mapIndexOf } from "../lib/history";
import { skillName, type GoalSkill } from "../lib/goals";
import { bestPerChart, chartKey, isLeftOut, keysOf, looksOverrated, SKILLSETS, skills, vibroOut } from "../lib/skills";
import { countAgain, leaveOut, leftOutNow } from "../lib/skills-left-out";
import { chartMods, type Mod } from "../lib/mods";
import { back, canGoBack, go } from "../lib/router";
import { MISS, type Judgement } from "../lib/replay";
import { judge, rateHint, review, type LossStretch, type Review } from "../lib/score-review";
import { events, store } from "../lib/store";
import type { ChartData, LivePlay, MapRow } from "../lib/types";
import { claimContentArt } from "../player";
import { icon } from "../ui/icons";
import { playParts, resultHero, partsEdge, type Part } from "../ui/result";
import { toast } from "../ui/controls";
import { collectionPicker, openSet } from "./actions";
import { pulseSection } from "./pulse";
import type { Attempt } from "../lib/attempts";
import { practiceChart, watchPlay } from "./fullscreen";
import { t, tn } from "../lib/i18n";

/** the results as lib/replay numbers them */
const JUDGED_NAMES = ["Perfect", "Great", "Good", "Ok", "Meh", "Miss"];
const JUDGED_COLOURS = ["#99eeff", "#66ccff", "#b3d944", "#88b300", "#ffcc22", "#ed1121"];
/** a mean hit error worth mentioning, real ms */
const LEAN = 5;
/** tries counted for the "Your tries" button at most */
const TRIES_COUNTED = 100;
/** a try and a score this close (ms) are the same pass */
const PASS_NEAR = 3 * 60_000;

export class ScoreView {
  readonly el: HTMLElement;
  private play: LivePlay | null = null;
  private session: LivePlay[] = [];
  private data: ChartData | null = null;
  private rv: Review | null = null;
  /** tries at the difficulty kept through Follow osu! (views/tries), this pass among them */
  private tries = 0;
  /** this pass as a try (lib/attempts), for the pulse during it */
  private attempt: Attempt | null = null;
  /** the play whose top is on the page: it stays (its ring runs once) while the rest fills in */
  private topOf: string | null = null;
  private job = 0;
  private offHistory: () => void;
  private offPrefs: () => void;

  constructor(private id: string) {
    this.el = document.createElement("section");
    this.el.className = "view score-view";
    this.el.innerHTML = `<div class="score-loading"><div class="skeleton" style="height:260px"></div></div>`;
    this.el.addEventListener("click", (e) => this.click(e.target as Element));
    // the play joins the history a moment after it's here (lib/history reloads on a new play)
    this.offHistory = historyEvents.on("history", () => this.fillSkills());
    this.offPrefs = events.on("prefs", (p) => {
      if ("skillsLeftOut" in p) this.fillSkills();
    });
    void this.load();
  }

  private mapIdx(): number {
    const id = this.play?.map;
    return id ? (store.snap?.maps.findIndex((m) => m.id === id) ?? -1) : -1;
  }

  private async load(): Promise<void> {
    const job = ++this.job;
    let play: LivePlay | null;
    try {
      play = await api.livePlay(this.id);
    } catch (e) {
      play = null;
      toast(asApiError(e).message, { kind: "danger" });
    }
    if (job !== this.job) return;
    this.play = play;
    if (!play) {
      this.el.innerHTML = `<div class="empty-state">${icon("info")}<div class="empty-title">${t("This play isn't here any more")}</div></div>`;
      return;
    }
    const [day, tries] = await Promise.all([
      api.livePlays(play.date - 24 * 3600_000).catch(() => [] as LivePlay[]),
      api.attemptsForMap(play.md5, TRIES_COUNTED).catch(() => []),
    ]);
    if (job !== this.job) return;
    const start = sessionStart(day.filter((p) => p.date <= play.date + 1), play.date);
    this.session = day.filter((p) => p.date >= start - 1);
    this.tries = tries.length;
    this.attempt = tries.find((a) => this.isThis(a)) ?? null;
    this.render();
    // the judging needs the chart (built with the score's chart mods) and its replay
    const mi = this.mapIdx();
    const map = mi >= 0 ? store.snap!.maps[mi] : null;
    if (!map) return;
    try {
      const mods = play.mods.filter((m): m is Mod => ["EZ", "HR", "MR"].includes(m));
      const [d, r] = await Promise.all([api.getChart(map.id, chartMods(mods, map.mode)), api.liveReplay(play.id)]);
      if (job !== this.job) return;
      this.data = d;
      const judged = judge(d, map.od, play.mods, play.rate ?? 1, r.frames);
      this.rv = judged ? review(d, judged, play.rate ?? 1) : null;
    } catch (e) {
      console.warn("[score]", asApiError(e).message);
    }
    if (job === this.job) this.render();
  }

  /** the try this pass was: a pass at the map that ended about when the score came */
  private isThis(a: Attempt): boolean {
    const p = this.play;
    return !!p && a.outcome === "pass" && a.md5 === p.md5 && Math.abs(a.ended - p.date) < PASS_NEAR;
  }

  /** a try came in (main.ts): this pass's comes a moment after its score */
  add(a: Attempt): void {
    if (this.attempt || !this.isThis(a)) return;
    this.attempt = a;
    this.tries++;
    this.render();
  }

  private render(): void {
    const p = this.play;
    if (!p) return;
    const mi = this.mapIdx();
    const map = mi >= 0 ? store.snap!.maps[mi] : null;
    const set = map ? store.snap!.sets[map.set] : null;
    const g = rankInfo(rankNumber(p.rank));
    const best = isBest(p);
    const delta = p.bestBefore === null ? null : p.accuracy - p.bestBefore;
    const mods = playMods(p);
    if (this.topOf !== p.id) {
      this.topOf = p.id;
      this.el.innerHTML = `${resultHero({
        art: set?.bg ? thumbUrl(set.bg, 1280) : null,
        back: canGoBack(),
        kicker: `${t("Just played")}, ${relativeTime(p.date)}`,
        title: p.title ?? t("A difficulty that isn't in the library"),
        line: [p.artist, p.version ? `[${p.version}]` : ""].filter(Boolean).join(" "),
        meta: `
          ${p.stars !== null ? srChip(p.stars) : ""}
          ${mods ? `<b>${esc(mods)}</b>` : ""}
          ${p.length ? `<span class="num">${duration(p.length / (p.rate ?? 1))}</span>` : ""}`,
        ring: { value: p.accuracy, label: g.label, color: g.color, mode: p.mode },
        figures: [
          { v: pct(p.accuracy), k: delta === null ? t("First pass") : best ? t("New best, +{d}", { d: pct(delta) }) : t("{d} to your best", { d: pct(-delta) }), up: best },
          { v: `${num(p.combo)}x`, k: t("Combo") },
          { v: num(p.score), k: t("Score") },
        ],
      })}<div class="res-body"></div>`;
    }
    const timing = this.timingSection();
    const session = this.sessionSection();
    this.el.querySelector(".res-body")!.innerHTML = `
      ${partsEdge(this.counts(p))}
      ${this.actions(map)}
      <section class="section score-skills" hidden></section>
      ${this.lossSection(map)}
      ${pulseSection(this.attempt?.heart, this.data, this.attempt?.rate)}
      <div class="res-cols${timing && session ? "" : " one"}">${timing}${session}</div>`;
    claimContentArt(set?.bg ? thumbUrl(set.bg, 640) : null);
    this.fillSkills();
  }

  /** osu!mania 4K to 7K: the skills this pass raised, and by how much (the skills just before it
   * against just after, as the Skills page works them out), with what the pass is worth. */
  private fillSkills(): void {
    const el = this.el.querySelector<HTMLElement>(".score-skills");
    const p = this.play;
    const snap = store.snap;
    if (!el || !p || !snap) return;
    const mi = this.mapIdx();
    const map = mi >= 0 ? snap.maps[mi] : null;
    const keys = map ? keysOf(map) : 0;
    if (!map || p.mode !== 3 || map.mode !== 3 || keys < 4 || keys > 7 || p.rank === "F") {
      el.hidden = true;
      return;
    }
    const h = historyNow();
    const mine = h?.plays.find((x) => x.mode === 3 && x.map === map.id && Math.abs(x.date - p.date) < 5000 && Math.abs(x.acc - p.accuracy) < 0.0005);
    if (!h || !mine) {
      if (!h) void loadHistory().catch(() => {});
      // still on its way, or not among your plays (another player's replay)
      el.hidden = !!h && !historyLoading();
      el.innerHTML = `<h2 class="section-title">${t("Skills")}</h2><div class="skeleton" style="height:58px"></div>`;
      return;
    }
    // not rated: mods that change the chart (Hold Off, Random …)
    if (!mine.ssr || mine.wife === undefined) {
      el.hidden = true;
      return;
    }
    const head = `
      <div class="score-skills-head">
        <h2 class="section-title">${t("Skills")} <span class="section-count num">${keys}K</span></h2>
        <button class="btn btn-ghost btn-sm score-skills-open" type="button">${icon("radar")}<span>${t("Open Skills")}</span></button>
      </div>`;
    // parts no hand plays as written (vibro.rs): the pass doesn't count
    if (vibroOut(mine)) {
      el.hidden = false;
      el.innerHTML = `${head}
        <div class="score-skill-odd">${icon("info")}<span>${
          mine.vibro === "vibro" ? t("Doesn't count: this map has vibro at this rate.") : t("Doesn't count: MinaCalc can't rate this map.")
        }</span></div>`;
      return;
    }
    const leftOut = leftOutNow();
    if (isLeftOut(map, leftOut)) {
      el.hidden = false;
      el.innerHTML = `${head}
        <div class="score-skill-odd">${icon("eye-off")}<span>${t("Doesn't count: you left this map out.")}</span>
          <button class="btn btn-ghost btn-sm score-count-again" type="button">${t("Count again")}</button>
        </div>`;
      return;
    }
    const before = skills(bestPerChart(h.plays, mapIndexOf, snap.maps, keys, { until: mine.date - 1, leftOut }), keys);
    const after = skills(bestPerChart(h.plays, mapIndexOf, snap.maps, keys, { until: mine.date, leftOut }), keys);
    // the skillset where the pass stands out most from the skill, if it looks overrated anywhere
    let oddAt: { k: number; by: number } | null = null;
    for (let k = 0; k < after.skills.length; k++) {
      const v = mine.ssr[k + 1] ?? 0;
      const skill = after.skills[k].value;
      if (skill && looksOverrated(v, skill, after.plays) && (!oddAt || v / skill > oddAt.by)) oddAt = { k, by: v / skill };
    }
    const lines: { key: GoalSkill; was: number | null; now: number | null }[] = [
      { key: "overall", was: before.overall, now: after.overall },
      ...after.skills.map((s, k) => ({ key: s.skillset as GoalSkill, was: before.skills[k].value, now: s.value })),
    ];
    const up = lines.filter((l) => l.now !== null && l.now - (l.was ?? 0) >= 0.005);
    const worth = t("This pass is worth {value} overall, at {wife} as Etterna counts it.", { value: fixed(mine.ssr[0], 2), wife: pct(mine.wife) });
    el.hidden = false;
    el.innerHTML = `
      ${head}
      ${
        up.length
          ? `<div class="score-skill-list">${up
              .map(
                (l) => `
                <div class="score-skill${l.key === "overall" ? " is-overall" : ""}">
                  <span class="score-skill-name">${skillName(l.key)}</span>
                  <b class="num">${fixed(l.now!, 2)}</b>
                  <span class="num score-skill-up">${l.was === null ? t("new") : `+${fixed(l.now! - l.was, 2)}`}</span>
                </div>`,
              )
              .join("")}</div>`
          : ""
      }
      <p class="chart-note">${up.length ? worth : `${t("No skill went up this time.")} ${worth}`}${
        mine.vibro === "adjusted" ? ` ${t("Vibro parts were cut out before rating.")}` : ""
      }</p>
      ${
        oddAt
          ? `<div class="score-skill-odd is-warn">${icon("alert")}<span>${t("Worth far more than your {skill}, maybe overrated.", { skill: skillName(SKILLSETS[oddAt.k]) })}</span>
              <button class="btn btn-ghost btn-sm score-leave-out" type="button">${t("Leave out")}</button>
            </div>`
          : ""
      }`;
  }

  /** The judgements as lazer counted them (or as judged here, for a replay without lazer's counts). */
  private counts(p: LivePlay): Part[] {
    const r = this.rv?.replay;
    if (r && !Object.values(p.statistics).some((n) => n > 0)) {
      return r.results.map((i) => ({ label: ("names" in r ? r.names[i] : undefined) ?? JUDGED_NAMES[i], n: this.rv!.counts[i], color: JUDGED_COLOURS[i] }));
    }
    return playParts(p);
  }

  private actions(map: MapRow | null): string {
    if (!map) return `<p class="chart-note">${t("This difficulty isn't in Fumen's library yet, so there's nothing to show on its chart. It turns up after the next import.")}</p>`;
    const worst = this.rv?.stretches[0];
    const hint = this.play ? rateHint(this.play.mode, this.play.accuracy, this.play.rate ?? 1) : null;
    return `
      <div class="score-actions">
        <button class="btn btn-primary score-watch" type="button"${this.rv ? "" : " disabled"}>${icon("play")}<span>${t("Watch the replay")}</span></button>
        ${worst ? `<button class="btn score-practice" type="button" data-a="${worst.start}" data-b="${worst.end}">${icon("repeat")}<span>${t("Practise the worst part")}</span></button>` : ""}
        ${hint ? `<button class="btn score-rate" type="button" data-rate="${hint}" data-tip="${t("Play it again at this rate in the fullscreen playfield")}">${icon("metronome")}<span>${t("Try it at {rate}×", { rate: fixed(hint, 2) })}</span></button>` : ""}
        <button class="btn btn-ghost score-collect" type="button">${icon("collection")}<span>${t("Add to collection")}</span></button>
        <button class="btn btn-ghost score-similar" type="button">${icon("similar")}<span>${t("Similar maps")}</span></button>
        ${this.tries > 1 ? `<button class="btn btn-ghost score-tries" type="button">${icon("flag")}<span>${t("Your tries")}</span><span class="num score-tries-n">${this.tries >= TRIES_COUNTED ? `${num(TRIES_COUNTED - 1)}+` : num(this.tries)}</span></button>` : ""}
        <button class="btn btn-ghost score-set" type="button">${icon("arrow-right")}<span>${t("Open the set")}</span></button>
      </div>`;
  }

  /** The song's density with what was lost over it, and the worst stretches. */
  private lossSection(map: MapRow | null): string {
    if (!map) return "";
    const rv = this.rv;
    const d = this.data;
    if (!rv || !d) return `<section class="section"><h2 class="section-title">${t("Where the accuracy went")}</h2><div class="skeleton" style="height:120px"></div></section>`;
    const total = d.analysis.end + 1000;
    const x = (ms: number) => ((ms / total) * 100).toFixed(3);
    const peak = Math.max(1, ...d.analysis.density);
    const w = ((1000 / total) * 100).toFixed(4);
    const bars = d.analysis.density.map((v, i) => (v ? `<i style="left:${x(d.analysis.start + i * 1000)}%;height:${((v / peak) * 100).toFixed(1)}%"></i>` : "")).join("");
    const most = Math.max(1e-9, ...rv.loss);
    const lost = rv.loss.map((v, i) => (v > 0 ? `<i style="left:${x(i * 1000)}%;height:${Math.max(6, (v / most) * 100).toFixed(1)}%"></i>` : "")).join("");
    const marks = rv.misses.map((m) => `<b style="left:${x(m)}%"></b>`).join("");
    const bands = rv.stretches.map((s, i) => `<span class="score-band" style="left:${x(s.start)}%;width:${(((s.end - s.start) / total) * 100).toFixed(3)}%" data-i="${i}"></span>`).join("");
    const list = rv.stretches.length
      ? rv.stretches.map((s, i) => this.stretchRow(s, i)).join("")
      : `<p class="chart-note">${rv.accuracy >= 0.9999 ? t("Nothing lost anywhere.") : t("The losses are spread over the whole song, no part stands out.")}</p>`;
    return `
      <section class="section">
        <h2 class="section-title">${t("Where the accuracy went")}</h2>
        <div class="score-graph" style="--w:${w}%" aria-label="${t("Notes per second, with the accuracy lost in each second")}">
          <div class="score-density">${bars}</div>
          <div class="score-lost">${lost}</div>
          <div class="score-misses">${marks}</div>
          ${bands}
        </div>
        <div class="score-graph-axis num"><span>0:00</span><span>${duration(total)}</span></div>
        <div class="score-stretches">${list}</div>
      </section>`;
  }

  private stretchRow(s: LossStretch, i: number): string {
    const parts = [
      s.misses ? tn(s.misses, "{n} miss", "{n} misses") : "",
      s.slips ? tn(s.slips, "{n} below the best result", "{n} below the best result") : "",
    ].filter(Boolean);
    return `
      <div class="score-stretch plate">
        <span class="score-stretch-n num">${i + 1}</span>
        <span class="score-stretch-when num">${duration(s.start)}–${duration(s.end)}</span>
        <span class="score-stretch-what">${esc(s.pattern ?? "")}</span>
        <span class="score-stretch-how">${parts.map((x) => `<span>${x}</span>`).join("")}</span>
        <span class="score-stretch-loss num">−${pct(s.loss)}</span>
        <button class="btn btn-sm score-practice" type="button" data-a="${s.start}" data-b="${s.end}">${icon("repeat")}<span>${t("Practise")}</span></button>
      </div>`;
  }

  private timingSection(): string {
    const tm = this.rv?.timing;
    if (!tm) return "";
    const lean = Math.abs(tm.mean) >= LEAN;
    const words = tm.mean >= 0 ? t("{ms} ms late on average", { ms: fixed(tm.mean, 1) }) : t("{ms} ms early on average", { ms: fixed(-tm.mean, 1) });
    return `
      <section class="section">
        <h2 class="section-title">${t("Timing")}</h2>
        ${this.spread(tm.mean)}
        <dl class="score-timing">
          <div><dd class="num">${words}</dd></div>
          <div data-tip="${t("How much the hits spread: 10 × their standard deviation, in ms. Lower is steadier.")}"><dt>${t("Unstable rate")}</dt><dd class="num">${fixed(tm.ur, 1)}</dd></div>
          <div><dt>${t("Early / late")}</dt><dd class="num">${num(tm.early)} / ${num(tm.late)}</dd></div>
        </dl>
        ${lean ? `<p class="chart-note">${t("If this stays the same over a few plays, an offset of {ms} ms in osu!lazer could help.", { ms: `${tm.mean > 0 ? "−" : "+"}${Math.round(Math.abs(tm.mean))}` })}</p>` : ""}
      </section>`;
  }

  /** The hits by how early or late they were, in the colours of what they gave. */
  private spread(mean: number): string {
    const rate = this.play?.rate ?? 1;
    const hits = (this.rv!.replay.judgements as readonly Judgement[]).filter((j) => !j.tail && j.result !== MISS && Number.isFinite(j.offset));
    const reach = Math.min(200, Math.max(20, ...hits.map((j) => Math.abs(j.offset / rate))));
    const step = Math.max(1, Math.ceil(reach / 24));
    const half = Math.ceil(reach / step);
    const bins = Array.from({ length: half * 2 + 1 }, () => [0, 0, 0, 0, 0, 0]);
    for (const j of hits) {
      const i = Math.round(j.offset / rate / step) + half;
      if (i >= 0 && i < bins.length) bins[i][j.result]++;
    }
    const top = Math.max(1, ...bins.map((b) => b.reduce((a, n) => a + n, 0)));
    const x = (ms: number) => ((ms / step + half + 0.5) / bins.length) * 100;
    return `
      <div class="score-hits" aria-label="${t("Early / late")}">
        ${bins.map((b) => `<span>${b.map((n, r) => (n ? `<i style="height:${((n / top) * 100).toFixed(2)}%;--c:${JUDGED_COLOURS[r]}"></i>` : "")).join("")}</span>`).join("")}
        <b class="score-hits-mean" style="left:${x(mean).toFixed(2)}%"></b>
      </div>
      <div class="score-graph-axis num"><span>−${half * step} ms</span><span>0</span><span>+${half * step} ms</span></div>`;
  }

  private sessionSection(): string {
    if (this.session.length < 2) return "";
    return `
      <section class="section">
        <h2 class="section-title">${t("This session")} <span class="section-count num">${this.session.length}</span></h2>
        <div class="score-session">${this.session
          .map((p) => {
            const g = rankInfo(rankNumber(p.rank));
            const bg = p.set ? store.snap?.sets.find((s) => s.id === p.set)?.bg : undefined;
            return `
              <button class="score-session-row plate${p.id === this.id ? " on" : ""}" type="button" data-id="${esc(p.id)}">
                <span class="thumb">${bg ? `<img src="${thumbUrl(bg, 160)}" alt="" loading="lazy" decoding="async" />` : ""}</span>
                <span class="grade" style="--c:${g.color}">${g.label}</span>
                <span class="score-session-title"><b>${esc(p.title ?? p.md5)}</b><span>${esc(p.version ?? "")}</span></span>
                <span class="score-session-acc num"><b>${pct(p.accuracy)}</b><span${isBest(p) ? ' class="up"' : ""}>${isBest(p) ? t("best") : relativeTime(p.date)}</span></span>
              </button>`;
          })
          .join("")}</div>
      </section>`;
  }

  private click(target: Element): void {
    const p = this.play;
    if (!p) return;
    const mi = this.mapIdx();
    if (target.closest(".res-back")) return back();
    const row = target.closest<HTMLElement>(".score-session-row");
    if (row?.dataset.id && row.dataset.id !== this.id) return go({ name: "score", id: row.dataset.id }, { replace: true });
    if (target.closest(".score-tries")) return go({ name: "tries", md5: p.md5 });
    if (target.closest(".score-skills-open")) return go({ name: "skills" });
    if (mi < 0) return;
    const map = store.snap!.maps[mi];
    if (target.closest(".score-leave-out")) return void leaveOut(map);
    if (target.closest(".score-count-again")) return countAgain(chartKey(map), map.id);
    if (target.closest(".score-watch")) {
      watchPlay(mi, {
        id: p.id,
        live: true,
        user: p.player,
        date: p.date,
        accuracy: p.accuracy,
        score: p.score,
        rank: rankNumber(p.rank),
        combo: p.combo,
        mods: p.mods,
        rate: p.rate ?? undefined,
        statistics: JSON.stringify(p.statistics),
      });
      return;
    }
    const pr = target.closest<HTMLElement>(".score-practice");
    if (pr) {
      practiceChart(mi, { section: { a: Number(pr.dataset.a), b: Number(pr.dataset.b) }, rate: p.rate ?? undefined });
      return;
    }
    const rate = target.closest<HTMLElement>(".score-rate");
    if (rate) return practiceChart(mi, { rate: Number(rate.dataset.rate) });
    const collect = target.closest<HTMLElement>(".score-collect");
    if (collect) return collectionPicker(collect, [mi]);
    if (target.closest(".score-similar")) return openSet(store.snap!.maps[mi].set, mi, { similar: true });
    if (target.closest(".score-set")) return openSet(store.snap!.maps[mi].set, mi);
    if (target.closest(".score-band")) {
      const s = this.rv?.stretches[Number((target.closest(".score-band") as HTMLElement).dataset.i)];
      if (s) practiceChart(mi, { section: { a: s.start, b: s.end }, rate: p.rate ?? undefined });
    }
  }

  destroy(): void {
    this.job++;
    this.offHistory();
    this.offPrefs();
    this.el.remove();
  }
}
