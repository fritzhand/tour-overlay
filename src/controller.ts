/* Runs the tour without drawing anything: which stage it is in, which step is playing,
   and what the buttons do. The overlay (overlay.ts) draws it; you can draw your own
   instead by subscribing to this controller.

   Imperative on purpose: Start, next, previous and play are clicks, and the first
   narration take has to begin inside the click that asked for it (a browser only
   allows sound once the visitor has acted).

   Pages. A step can name the page it runs on. When the next step is on another page:
   - with a `navigate` option (a single-page app's router), the controller calls it and
     plays on; the overlay finds the step's element once the new page renders it;
   - without one, the controller saves its place in sessionStorage and loads the page;
     createTour picks the run up when that page loads (the sound may then wait for a
     press of play, because a new page starts without the visitor's permission).
   A page can have `:name` segments ("/projects/:id"). The controller keeps the values it
   has seen on earlier steps and fills them in when it goes to such a page; with no value
   to fill in, the step runs where the visitor is. */
import { chaptersFor, fillPage, matchPage, runFrom, takeOf, type TourScript, type TourStep, type VoiceManifest } from "./core.js";
import { StepPlayer } from "./player.js";

/** closed; the launcher; running a step; the closing card. */
export type TourStage = "closed" | "launch" | "run" | "end";

export interface TourState {
  stage: TourStage;
  /** The chapter the launcher's Start begins with, then the chapter the run started from. */
  startAt: string;
  /** Whose chapters the launcher lists (null: every chapter). */
  audience: string | null;
  /** The run: the steps from startAt to the last chapter the audience can reach. */
  steps: TourStep[];
  index: number;
  paused: boolean;
  muted: boolean;
  /** The browser would not start the narration: the visitor presses play to hear it. */
  blocked: boolean;
  /** Whether the first-visit offer may open the launcher. */
  autoOffer: boolean;
}

export type TourEvent =
  | { type: "open"; chapter: string; entry: string }
  | { type: "start"; chapter: string }
  | { type: "step"; chapter: string; index: number; stepId: string }
  | { type: "blocked"; stepId: string }
  | { type: "complete"; chapter: string }
  | { type: "close"; chapter: string; index: number; stage: TourStage };

export interface ControllerOptions {
  script: TourScript;
  manifest?: VoiceManifest | null;
  /** Where the takes are served: `${audioBase}${step.id}.mp3`. Default "/tour/voice/". */
  audioBase?: string;
  /** Prefix for what the tour stores in the browser. Default "tour". */
  storageKey?: string;
  /** A single-page app's router. Without it, a step on another page loads that page. */
  navigate?: (page: string) => void;
  /** The current location, for page matching. Default: location.pathname and location.search. */
  location?: () => { pathname: string; search: string };
  /** Called as each step starts: put your app in the state the step describes (step.scene). */
  onStep?: (step: TourStep, index: number) => void;
  /** Called when the tour stops, with the stage it ends in: put your app back. */
  onStop?: (stage: TourStage) => void;
  /** Analytics. */
  onEvent?: (event: TourEvent) => void;
}

interface Saved {
  startAt: string;
  audience: string | null;
  index: number;
  muted: boolean;
  params?: Record<string, string>;
}

/* Browser storage can be missing or throw (private windows, blocked site data). Never let it stop the tour. */
const store = (kind: "local" | "session") => {
  try {
    return kind === "local" ? globalThis.localStorage : globalThis.sessionStorage;
  } catch {
    return undefined;
  }
};
const read = (kind: "local" | "session", k: string): string | null => {
  try {
    return store(kind)?.getItem(k) ?? null;
  } catch {
    return null;
  }
};
const write = (kind: "local" | "session", k: string, v: string | null): void => {
  try {
    if (v === null) store(kind)?.removeItem(k);
    else store(kind)?.setItem(k, v);
  } catch {
    /* non-critical */
  }
};

export class TourController {
  readonly script: TourScript;
  readonly manifest: VoiceManifest | null;
  readonly audioBase: string;
  private opts: ControllerOptions;
  private state: TourState;
  private listeners = new Set<() => void>();
  private player = new StepPlayer();
  /** Bumped whenever a step starts or the tour stops, so a stale step's end is ignored. */
  private token = 0;
  private key: string;
  /** The chapter the launcher was aimed at: marked seen with the run, so its offer does not return. */
  private aimed: string | null = null;
  /** Values of `:name` page segments seen during this run, for going to the next page. */
  private params: Record<string, string> = {};

  constructor(opts: ControllerOptions) {
    this.opts = opts;
    this.script = opts.script;
    this.manifest = opts.manifest ?? null;
    this.audioBase = opts.audioBase ?? "/tour/voice/";
    this.key = opts.storageKey ?? "tour";
    if (!this.script?.chapters?.length || !this.script.steps?.length) throw new Error("tour-overlay: the script needs at least one chapter and one step");
    this.state = {
      stage: "closed",
      startAt: this.script.chapters[0].id,
      audience: null,
      steps: [],
      index: 0,
      paused: false,
      muted: read("local", `${this.key}:muted`) === "1",
      blocked: false,
      autoOffer: read("local", `${this.key}:offer`) !== "0",
    };
  }

  /* ── store ─────────────────────────────────────────── */
  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };
  getState = (): TourState => this.state;
  private set(patch: Partial<TourState>): void {
    this.state = { ...this.state, ...patch };
    for (const l of [...this.listeners]) l();
  }
  private emit(e: TourEvent): void {
    try {
      this.opts.onEvent?.(e);
    } catch {
      /* analytics never breaks the tour */
    }
  }

  get step(): TourStep | undefined {
    return this.state.stage === "run" ? this.state.steps[this.state.index] : undefined;
  }
  takeFor(step: TourStep) {
    return takeOf(step, this.manifest, this.audioBase);
  }

  /* ── seen and offer ────────────────────────────────── */
  hasSeen(chapter: string): boolean {
    return read("local", `${this.key}:seen:${chapter}`) === "1";
  }
  /** The chapter the run started from, every chapter it played, and the one the launcher offered. */
  private markSeen(): void {
    const { startAt, steps } = this.state;
    const chapters = new Set([startAt, ...steps.map((s) => s.chapter)]);
    if (this.aimed) chapters.add(this.aimed);
    for (const c of chapters) write("local", `${this.key}:seen:${c}`, "1");
    this.aimed = null;
  }
  /** Turn the first-visit offer on or off (a setting in your app). */
  setAutoOffer = (on: boolean): void => {
    write("local", `${this.key}:offer`, on ? "1" : "0");
    this.set({ autoOffer: on });
  };
  /** Forget which chapters were seen (for a "show tips again" setting). */
  resetSeen(): void {
    for (const c of this.script.chapters) write("local", `${this.key}:seen:${c.id}`, null);
  }

  /* ── stages ────────────────────────────────────────── */
  /** Open the launcher, aimed at `chapter` when the audience can reach it. */
  open(chapter: string | null = null, opts: { audience?: string | null; entry?: string } = {}): void {
    const audience = opts.audience ?? null;
    const reach = chaptersFor(this.script, audience).map((c) => c.id);
    const startAt = chapter && reach.includes(chapter) ? chapter : reach[0];
    if (!startAt) return;
    this.halt();
    this.aimed = startAt;
    this.emit({ type: "open", chapter: startAt, entry: opts.entry ?? "button" });
    this.set({ stage: "launch", audience, startAt, steps: [], index: 0, paused: false, blocked: false });
  }

  /** The first-visit offer: opens the launcher once, unless turned off or that chapter was seen. */
  offer(chapter: string | null = null, opts: { audience?: string | null } = {}): boolean {
    const c = chapter ?? this.script.chapters[0].id;
    if (this.state.stage !== "closed" || !this.state.autoOffer || this.hasSeen(c)) return false;
    this.open(c, { ...opts, entry: "offer" });
    return true;
  }

  /** Start running at `chapter`. Call it inside a click, so the narration may play. */
  start(chapter: string | null = null, opts: { audience?: string | null } = {}): void {
    const audience = opts.audience !== undefined ? opts.audience : this.state.audience;
    const c = chapter ?? this.state.startAt;
    const steps = runFrom(this.script, c, audience);
    if (!steps.length) return;
    this.player.unlock();
    this.emit({ type: "start", chapter: c });
    this.params = this.seenParams(steps);
    this.set({ stage: "run", startAt: c, audience, steps, index: 0 });
    this.goTo(0);
  }

  goTo(i: number): void {
    const { steps, stage, startAt } = this.state;
    if (stage !== "run") return;
    if (i >= steps.length) return this.finish();
    const index = Math.max(0, i);
    const step = steps[index];
    const loc = this.where();
    const here = step.page && loc ? matchPage(step.page, loc.pathname, loc.search) : {};
    const target = here === null && step.page ? fillPage(step.page, this.params) : null;
    if (here) Object.assign(this.params, here);
    else if (target === null) console.warn(`tour-overlay: ${step.id}: no value for a segment of ${step.page}; the step runs on this page`);
    if (target !== null) {
      if (this.opts.navigate) {
        this.opts.navigate(target);
      } else if (typeof location !== "undefined") {
        // Another page: remember the place, and go there. createTour resumes on load.
        this.halt();
        this.save({ startAt, audience: this.state.audience, index, muted: this.state.muted, params: this.params });
        this.set({ index, paused: true });
        location.assign(target);
        return;
      }
    }
    const mine = ++this.token;
    this.set({ index, paused: false, blocked: false });
    if (!this.opts.navigate) this.save({ startAt, audience: this.state.audience, index, muted: this.state.muted, params: this.params });
    this.emit({ type: "step", chapter: startAt, index, stepId: step.id });
    try {
      this.opts.onStep?.(step, index);
    } catch (e) {
      console.error("tour-overlay: onStep threw", e);
    }
    this.player.play({
      step,
      take: this.takeFor(step),
      muted: this.state.muted,
      onEnd: () => {
        if (this.token === mine) this.goTo(index + 1);
      },
      onBlocked: () => {
        if (this.token !== mine) return;
        this.player.pause();
        this.emit({ type: "blocked", stepId: step.id });
        this.set({ paused: true, blocked: true });
      },
    });
    const after = steps[index + 1];
    if (after && (!after.page || after.page === step.page)) this.player.preload(this.takeFor(after));
  }

  next = (): void => {
    this.player.unlock();
    this.goTo(this.state.index + 1);
  };
  prev = (): void => {
    this.player.unlock();
    this.goTo(Math.max(0, this.state.index - 1));
  };

  goToChapter(chapter: string): void {
    const i = this.state.steps.findIndex((s) => s.chapter === chapter);
    if (i >= 0) {
      this.player.unlock();
      this.goTo(i);
    }
  }

  setPaused(paused: boolean): void {
    if (this.state.stage !== "run") return;
    if (paused) this.player.pause();
    else {
      this.player.unlock();
      this.player.resume();
    }
    this.set({ paused, blocked: paused ? this.state.blocked : false });
  }
  togglePause = (): void => this.setPaused(!this.state.paused);

  toggleMute = (): void => {
    const muted = !this.state.muted;
    this.player.setMuted(muted);
    write("local", `${this.key}:muted`, muted ? "1" : "0");
    this.set({ muted });
  };

  /** The last step is done: the closing card. */
  private finish(): void {
    this.halt();
    this.save(null);
    this.markSeen();
    this.emit({ type: "complete", chapter: this.state.startAt });
    this.set({ stage: "end", paused: false, blocked: false });
    this.opts.onStop?.("end");
  }

  /** Leave the tour (Esc, close, Not now, Done). Marks it seen, so the first-visit offer does not return. */
  close = (): void => {
    const { stage, startAt, index } = this.state;
    if (stage === "closed") return;
    this.halt();
    this.save(null);
    this.markSeen();
    this.emit({ type: "close", chapter: startAt, index, stage });
    this.set({ stage: "closed", paused: false, blocked: false });
    if (stage === "run") this.opts.onStop?.("closed");
  };

  /* ── pages ─────────────────────────────────────────── */
  /** The `:name` values the current location gives to any of the run's pages. */
  private seenParams(steps: TourStep[]): Record<string, string> {
    const loc = this.where();
    const params: Record<string, string> = {};
    if (loc) for (const s of steps) if (s.page) Object.assign(params, matchPage(s.page, loc.pathname, loc.search));
    return params;
  }

  private where(): { pathname: string; search: string } | null {
    if (this.opts.location) return this.opts.location();
    if (typeof location === "undefined") return null;
    return { pathname: location.pathname, search: location.search };
  }
  private save(s: Saved | null): void {
    write("session", `${this.key}:run`, s ? JSON.stringify(s) : null);
  }

  /**
   * Pick up a run that loaded this page to show its next step. Returns false (and
   * forgets the run) when the visitor has gone somewhere else in the meantime.
   */
  resume(): boolean {
    const raw = read("session", `${this.key}:run`);
    if (!raw || this.state.stage !== "closed") return false;
    let saved: Saved;
    try {
      saved = JSON.parse(raw);
    } catch {
      this.save(null);
      return false;
    }
    const steps = runFrom(this.script, saved.startAt, saved.audience);
    const step = steps[saved.index];
    const loc = this.where();
    if (!step || (step.page && loc && !matchPage(step.page, loc.pathname, loc.search))) {
      this.save(null);
      return false;
    }
    this.params = { ...saved.params };
    this.player.unlock();
    this.set({ stage: "run", startAt: saved.startAt, audience: saved.audience, steps, index: saved.index, muted: !!saved.muted });
    this.goTo(saved.index);
    return true;
  }

  private halt(): void {
    this.token++;
    this.player.stop();
  }

  destroy(): void {
    this.halt();
    this.listeners.clear();
  }
}
