/* Plays one step: the narration take (or, with no take, a reading-pace clock), then a
   short pause before the next step.

   One <audio> element is reused for every step. It is created inside the visitor's
   press of Start (unlock), which is what lets later steps start on their own: a browser
   only allows sound once the visitor has acted on the page. */
import { DWELL_S, readingMs, type Take, type TourStep } from "./core.js";

/** A timer that can be paused: the time left is kept. */
export class Clock {
  private id: ReturnType<typeof setTimeout> | undefined;
  private left = 0;
  private at = 0;
  private fn: (() => void) | null = null;
  private running = false;

  start(ms: number, fn: () => void): void {
    this.cancel();
    this.left = ms;
    this.fn = fn;
    this.resume();
  }
  pause(): void {
    if (!this.running) return;
    clearTimeout(this.id);
    this.left -= Date.now() - this.at;
    this.running = false;
  }
  resume(): void {
    if (this.running || !this.fn) return;
    this.running = true;
    this.at = Date.now();
    this.id = setTimeout(() => {
      this.running = false;
      const fn = this.fn;
      this.fn = null;
      fn?.();
    }, Math.max(0, this.left));
  }
  cancel(): void {
    clearTimeout(this.id);
    this.fn = null;
    this.running = false;
  }
}

export interface PlayArgs {
  step: TourStep;
  take: Take | null;
  muted: boolean;
  onEnd: () => void;
  /** The browser refused to start the narration (no sound allowed yet). */
  onBlocked: () => void;
}

const errName = (e: unknown) => (e as { name?: string } | null)?.name;

/** Starts playback. Some engines return nothing from play(). */
function tryPlay(a: HTMLAudioElement, onRefused: (e: unknown) => void): void {
  try {
    const p = a.play() as Promise<void> | undefined;
    if (p && typeof p.catch === "function") p.catch(onRefused);
  } catch (e) {
    onRefused(e);
  }
}

export class StepPlayer {
  private audio: HTMLAudioElement | null = null;
  private voiceClock = new Clock();
  private dwell = new Clock();
  private args: PlayArgs | null = null;
  private mode: "audio" | "clock" = "clock";
  private paused = false;
  private voiceDone = false;

  /** Call inside a click or key press. Safe to call more than once. */
  unlock(): void {
    if (this.audio || typeof Audio === "undefined") return;
    const a = new Audio();
    a.preload = "auto";
    a.addEventListener("ended", () => this.mode === "audio" && this.settle());
    // A file that will not load is not worth stopping for: carry on at reading pace.
    a.addEventListener("error", () => this.mode === "audio" && this.args && this.readInstead());
    this.audio = a;
  }

  play(args: PlayArgs): void {
    this.stop();
    this.args = args;
    this.paused = false;
    this.voiceDone = false;
    const a = this.audio;
    if (!args.take || !a) return this.readInstead();
    this.mode = "audio";
    a.muted = args.muted;
    a.src = args.take.url;
    tryPlay(a, (e) => {
      // A later step (or stop) took over the element: this rejection is not ours.
      if (this.args !== args || errName(e) === "AbortError") return;
      // Only a refusal to start asks the visitor to press play; anything else reads instead.
      if (errName(e) === "NotAllowedError") args.onBlocked();
      else this.readInstead();
    });
  }

  private readInstead(): void {
    if (!this.args || this.voiceDone) return;
    this.mode = "clock";
    this.voiceClock.start(readingMs(this.args.step.say || this.args.step.text), () => this.settle());
    if (this.paused) this.voiceClock.pause();
  }

  /** The voice is done: a short pause, then the next step. */
  private settle(): void {
    if (!this.args || this.voiceDone) return;
    this.voiceDone = true;
    const done = this.args.onEnd;
    this.dwell.start(DWELL_S * 1000, () => done());
    if (this.paused) this.dwell.pause();
  }

  pause(): void {
    this.paused = true;
    this.audio?.pause();
    this.voiceClock.pause();
    this.dwell.pause();
  }

  /** Call inside a click or key press: the browser may have refused to start the sound. */
  resume(): void {
    this.paused = false;
    const a = this.audio;
    const args = this.args;
    if (this.mode === "audio" && !this.voiceDone && a?.src && args) {
      tryPlay(a, (e) => {
        if (this.args === args && errName(e) === "NotAllowedError") args.onBlocked();
      });
    }
    this.voiceClock.resume();
    this.dwell.resume();
  }

  setMuted(muted: boolean): void {
    if (this.audio) this.audio.muted = muted;
  }

  private warm: HTMLAudioElement | null = null;

  /** Fetch the next take ahead of time, so the browser has it cached. */
  preload(take: Take | null): void {
    if (!take || typeof Audio === "undefined") return;
    if (!this.warm) {
      this.warm = new Audio();
      this.warm.preload = "auto";
    }
    this.warm.src = take.url;
  }

  stop(): void {
    this.args = null;
    this.voiceClock.cancel();
    this.dwell.cancel();
    this.audio?.pause();
  }
}
