/* Draws a TourController: the launcher, the spotlight on the element a step describes,
   the caption card with its controls, and the closing card. Plain DOM, no framework, so
   it works the same in a static site, React, Vue, Svelte or anything else.

   Captions are always on: the card shows the narration's words, so the tour works with
   the sound off and for people who cannot hear it. The spotlight takes no pointer
   events, so the page underneath stays usable while the tour runs. */
import { chapterSeconds, chaptersFor, duration, fitRing, hasVoice, nearestDelta, placeCard, safeHref, scrollDelta, stepSeconds, type Box, type Insets, type TourStep } from "./core.js";
import type { TourController, TourState } from "./controller.js";

export interface TourStrings {
  launchTitle: string;
  start: string;
  startAt: (chapterTitle: string) => string;
  notNow: string;
  about: (duration: string) => string;
  /** Small print under the launcher when the tour has a voice. */
  fine: string;
  /** Small print under the launcher when no step has a take: captions only. */
  fineNoVoice: string;
  chaptersLabel: string;
  endTitle: string;
  endText: string;
  done: string;
  again: string;
  close: string;
  prev: string;
  next: string;
  finish: string;
  play: string;
  pause: string;
  mute: string;
  unmute: string;
  blocked: string;
  stepOf: (chapterTitle: string, n: number, of: number) => string;
  region: string;
  chapters: string;
  newTab: string;
}

export const DEFAULT_STRINGS: TourStrings = {
  launchTitle: "Take the tour",
  start: "Start the tour",
  startAt: (t) => `Start: ${t}`,
  notNow: "Not now",
  about: (d) => `about ${d}`,
  fine: "Words appear on screen as they are spoken. Press Esc to leave at any time.",
  fineNoVoice: "Press Esc to leave at any time.",
  chaptersLabel: "Start from a chapter",
  endTitle: "That is the tour",
  endText: "",
  done: "Done",
  again: "Watch again",
  close: "Close the tour",
  prev: "Previous step",
  next: "Next step",
  finish: "Finish the tour",
  play: "Play",
  pause: "Pause",
  mute: "Mute the narration",
  unmute: "Turn the narration on",
  blocked: "Press play to hear the narration.",
  stepOf: (c, n, of) => `${c} · ${n} of ${of}`,
  region: "Guided tour",
  chapters: "Chapters",
  newTab: "(opens in a new tab)",
};

export interface OverlayOptions {
  strings?: Partial<TourStrings>;
  /** Space the card and the spotlight keep clear: a fixed header, a bottom navigation. A function, so it can measure. */
  insets?: () => Partial<Insets>;
  /** When the card docks full width. Default "(max-width: 640px)". */
  narrowQuery?: string;
  /** "auto" follows the system; "light" or "dark" forces one. Default "auto". */
  theme?: "auto" | "light" | "dark";
  /** The ring's distance from the element's edge, in pixels. Default 6. */
  padding?: number;
  /** Lowest z-index the overlay uses (it uses this and the next three). Default 2147483000. */
  zIndex?: number;
  /** The element focus returns to when the tour closes, if nothing else had focus. */
  returnFocus?: () => HTMLElement | null;
}

const ICON = {
  prev: '<svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true"><path d="M6 6h2v12H6zM20 6v12L9.5 12z"/></svg>',
  next: '<svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true"><path d="M16 6h2v12h-2zM4 6l10.5 6L4 18z"/></svg>',
  play: '<svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true"><path d="M8 5.5v13l11-6.5z"/></svg>',
  pause: '<svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true"><path d="M7 5h4v14H7zM13 5h4v14h-4z"/></svg>',
  sound: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 9v6h4l5 4V5L8 9z"/><path d="M16 9a4 4 0 0 1 0 6M18.5 6.5a8 8 0 0 1 0 11"/></svg>',
  muted: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 9v6h4l5 4V5L8 9z"/><path d="M17 9l5 6M22 9l-5 6"/></svg>',
  close: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>',
  external: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/></svg>',
};

const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const matches = (q: string) => typeof matchMedia === "function" && matchMedia(q).matches;
const reducedMotion = () => matches("(prefers-reduced-motion: reduce)");
const sameBox = (a: Box | null, b: Box | null) => a === b || (!!a && !!b && a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h);

function visible(el: Element): el is HTMLElement {
  const r = (el as HTMLElement).getBoundingClientRect();
  return r.width > 1 && r.height > 1 && getComputedStyle(el).visibility !== "hidden";
}

/** Is the element in a panel of its own (a fixed header, a drawer, a scrolling sidebar), and not part of the page's flow? */
function inPanel(el: HTMLElement): boolean {
  for (let p: HTMLElement | null = el; p && p !== document.body; p = p.parentElement) {
    const s = getComputedStyle(p);
    if (s.position === "fixed" || (p !== el && /(auto|scroll)/.test(s.overflowY) && p.scrollHeight > p.clientHeight)) return true;
  }
  return false;
}

/** The boxes around an element that a reader can scroll, from the inside out, up to a fixed panel. */
function scrollers(el: HTMLElement, axis: "X" | "Y"): HTMLElement[] {
  const out: HTMLElement[] = [];
  for (let p: HTMLElement | null = el; p && p !== document.body; p = p.parentElement) {
    const s = getComputedStyle(p);
    const more = axis === "X" ? p.scrollWidth > p.clientWidth : p.scrollHeight > p.clientHeight;
    if (p !== el && more && /(auto|scroll)/.test(axis === "X" ? s.overflowX : s.overflowY)) out.push(p);
    if (s.position === "fixed") break;
  }
  return out;
}

/** Is part of a panel's element outside the window, or scrolled out of the panel's own view? */
function clipped(el: HTMLElement, vp: { w: number; h: number }): boolean {
  const r = el.getBoundingClientRect();
  if (r.top < 0 || r.bottom > vp.h) return true;
  const down = scrollers(el, "Y").some((p) => { const b = p.getBoundingClientRect(); return r.top < b.top - 1 || r.bottom > b.bottom + 1; });
  return down || scrollers(el, "X").some((p) => { const b = p.getBoundingClientRect(); return r.left < b.left - 1 || r.right > b.right + 1; });
}

/** Brings an element of the page's flow into view sideways: a card in a carousel, a column of a wide table. Returns what is left for the window to scroll. */
function revealAcross(el: HTMLElement, vp: { w: number; h: number }, behavior: ScrollBehavior): number {
  const r = el.getBoundingClientRect();
  let left = r.left;
  for (const p of scrollers(el, "X")) {
    const b = p.getBoundingClientRect();
    const from = b.left + p.clientLeft;
    let by = nearestDelta(left, r.width, from, from + p.clientWidth);
    // A carousel that snaps would settle on a neighbor from the nearest place, so aim for the middle.
    if (by && !/^(none)?$/.test(getComputedStyle(p).scrollSnapType) && r.width < p.clientWidth) by = left + r.width / 2 - from - p.clientWidth / 2;
    const want = p.scrollLeft + Math.round(by);
    // Right-to-left scrollers count down from 0.
    const max = p.scrollWidth - p.clientWidth;
    const to = getComputedStyle(p).direction === "rtl" ? Math.min(0, Math.max(-max, want)) : Math.max(0, Math.min(max, want));
    if (Math.abs(to - p.scrollLeft) < 2) continue;
    left -= to - p.scrollLeft;
    p.scrollTo({ left: to, behavior });
  }
  // A page that hides what sticks out sideways gives the reader no way to scroll back.
  const fixedWidth = [document.documentElement, document.body].some((n) => /(hidden|clip)/.test(getComputedStyle(n).overflowX));
  const by = fixedWidth ? 0 : Math.round(nearestDelta(left, r.width, 0, vp.w));
  return Math.abs(by) < 2 ? 0 : by;
}

/** The element a step points at: the first visible element carrying any of its names, in the order given. */
export function findTarget(spot: TourStep["spot"]): HTMLElement | null {
  if (!spot) return null;
  for (const name of Array.isArray(spot) ? spot : [spot]) {
    const hit = Array.from(document.querySelectorAll(`[data-tour="${CSS.escape(name)}"]`)).find(visible);
    if (hit) return hit as HTMLElement;
  }
  return null;
}

export class TourOverlay {
  private c: TourController;
  private o: OverlayOptions;
  private s: TourStrings;
  private unsub: () => void;
  private dialog: HTMLDivElement | null = null;
  private spot: HTMLDivElement | null = null;
  private card: HTMLElement | null = null;
  private raf = 0;
  private waitTimer: ReturnType<typeof setTimeout> | undefined;
  private settleUntil = 0;
  private ro: ResizeObserver | null = null;
  private mo: MutationObserver | null = null;
  private observedTarget: HTMLElement | null = null;
  private box: Box | null = null;
  private target: HTMLElement | null = null;
  private scrolledFor = "";
  private renderedStep = "";
  private renderedStage: TourState["stage"] = "closed";
  private attached = false;
  private opener: HTMLElement | null = null;
  private inerted: HTMLElement[] = [];

  constructor(controller: TourController, options: OverlayOptions = {}) {
    this.c = controller;
    this.o = options;
    this.s = { ...DEFAULT_STRINGS, ...options.strings };
    this.unsub = controller.subscribe(() => this.sync());
    this.sync();
  }

  /* ── reacting to the controller ─────────────────────── */
  private sync(): void {
    const st = this.c.getState();
    const was = this.renderedStage;
    if (st.stage !== was) {
      if (was === "closed") this.attach();
      this.renderedStage = st.stage;
      this.renderedStep = "";
      if (st.stage === "closed") return this.detach();
      if (st.stage === "launch") this.showLauncher(st);
      if (st.stage === "end") this.showEnd();
      if (st.stage === "run") this.showRun();
    }
    if (st.stage === "run") {
      const step = st.steps[st.index];
      if (step && step.id !== this.renderedStep) this.renderCard(st, step);
      this.updateControls(st);
    }
  }

  private attach(): void {
    if (this.attached || typeof document === "undefined") return;
    this.attached = true;
    const active = document.activeElement;
    this.opener = active instanceof HTMLElement && active !== document.body ? active : null;
    window.addEventListener("keydown", this.onKey, true);
    document.addEventListener("visibilitychange", this.onHide);
  }

  private detach(): void {
    if (!this.attached) return;
    this.attached = false;
    window.removeEventListener("keydown", this.onKey, true);
    document.removeEventListener("visibilitychange", this.onHide);
    this.removeDialog();
    this.removeRun();
    const back = this.opener?.isConnected ? this.opener : this.o.returnFocus?.() ?? document.querySelector<HTMLElement>("[data-tour-open]");
    this.opener = null;
    requestAnimationFrame(() => back?.focus({ preventScroll: true }));
  }

  private layer(el: HTMLElement, z: number): HTMLElement {
    el.classList.add("to-layer");
    el.dataset.toTheme = this.o.theme ?? "auto";
    el.style.zIndex = String((this.o.zIndex ?? 2147483000) + z);
    return el;
  }

  /* ── the launcher and the closing card: modal dialogs ─ */
  private mountDialog(html: string, labelledBy: string): HTMLDivElement {
    this.removeDialog();
    this.removeRun();
    const back = this.layer(document.createElement("div"), 2) as HTMLDivElement;
    back.className += " to-backdrop";
    back.innerHTML = `<div class="to-dialog" role="dialog" aria-modal="true" aria-labelledby="${labelledBy}">${html}</div>`;
    // Close on click, not pointerdown: on touch screens the tap would fall through to the page underneath.
    back.addEventListener("click", (e) => e.target === back && this.c.close());
    back.addEventListener("keydown", (e) => this.trapTab(e, back));
    document.body.appendChild(back);
    this.dialog = back;
    // While the dialog is up, the page behind it is out of reach of the keyboard and assistive technology.
    for (const el of Array.from(document.body.children) as HTMLElement[]) {
      if (el === back || el.classList.contains("to-layer") || el.inert) continue;
      el.inert = true;
      this.inerted.push(el);
    }
    return back;
  }

  private removeDialog(): void {
    this.dialog?.remove();
    this.dialog = null;
    for (const el of this.inerted) el.inert = false;
    this.inerted = [];
  }

  private trapTab(e: KeyboardEvent, root: HTMLElement): void {
    if (e.key !== "Tab") return;
    const items = Array.from(root.querySelectorAll<HTMLElement>("button, a[href]")).filter((el) => !el.hasAttribute("disabled"));
    if (!items.length) return;
    const first = items[0];
    const last = items[items.length - 1];
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  }

  private showLauncher(st: TourState): void {
    const { script, manifest } = this.c;
    const s = this.s;
    const chapters = chaptersFor(script, st.audience);
    const aimed = chapters.find((c) => c.id === st.startAt) ?? chapters[0];
    const fromStart = aimed.id === chapters[0].id;
    const total = chapters.reduce((n, c) => n + chapterSeconds(script, c.id, manifest), 0);
    const list =
      chapters.length > 1
        ? `<ol class="to-chapters" aria-label="${esc(s.chaptersLabel)}">${chapters
            .map((c) => `<li><button type="button" class="to-chapter" data-chapter="${esc(c.id)}"><span>${esc(c.title)}</span><span class="to-dim">${esc(duration(chapterSeconds(script, c.id, manifest)))}</span></button></li>`)
            .join("")}</ol>`
        : "";
    const fine = [script.note, hasVoice(script, manifest) ? s.fine : s.fineNoVoice].filter(Boolean).map(esc).join(" ");
    const el = this.mountDialog(
      `<h2 id="to-launch-title" class="to-h">${esc(script.title ?? s.launchTitle)}</h2>` +
        (script.lede ? `<p class="to-lede">${esc(script.lede)}</p>` : "") +
        list +
        `<div class="to-actions"><button type="button" class="to-btn to-btn-primary" data-act="start">${ICON.play}${esc(fromStart ? s.start : s.startAt(aimed.title))}</button>` +
        `<span class="to-dim">${esc(fromStart ? s.about(duration(total)) : duration(chapterSeconds(script, aimed.id, manifest)))}</span>` +
        `<button type="button" class="to-btn to-btn-quiet" data-act="close">${esc(s.notNow)}</button></div>` +
        (fine ? `<p class="to-fine">${fine}</p>` : ""),
      "to-launch-title",
    );
    el.addEventListener("click", (e) => {
      const b = (e.target as HTMLElement).closest<HTMLButtonElement>("button");
      if (!b) return;
      // These clicks are what let the browser play the narration.
      if (b.dataset.chapter) this.c.start(b.dataset.chapter);
      else if (b.dataset.act === "start") this.c.start(aimed.id);
      else if (b.dataset.act === "close") this.c.close();
    });
    el.querySelector<HTMLButtonElement>('[data-act="start"]')?.focus();
  }

  private showEnd(): void {
    const end = this.c.script.end ?? {};
    const s = this.s;
    const actions = (end.actions ?? [])
      .map((a) => {
        const href = safeHref(a.href);
        if (!href) return "";
        return `<a class="to-btn${a.primary ? " to-btn-primary" : ""}" href="${esc(href)}"${a.newTab ? ' target="_blank" rel="noopener noreferrer"' : ""}>${esc(a.label)}</a>`;
      })
      .join("");
    const text = end.text ?? s.endText;
    const el = this.mountDialog(
      `<h2 id="to-end-title" class="to-h">${esc(end.title ?? s.endTitle)}</h2>` +
        (text ? `<p class="to-lede">${esc(text)}</p>` : "") +
        `<div class="to-actions">${actions}` +
        `<button type="button" class="to-btn${actions ? "" : " to-btn-primary"}" data-act="close">${esc(s.done)}</button>` +
        `<button type="button" class="to-btn to-btn-quiet" data-act="again">${esc(s.again)}</button></div>`,
      "to-end-title",
    );
    el.addEventListener("click", (e) => {
      const b = (e.target as HTMLElement).closest<HTMLButtonElement>("button");
      if (b?.dataset.act === "again") this.c.start(this.c.getState().startAt);
      else if (b?.dataset.act === "close") this.c.close();
    });
    el.querySelector<HTMLElement>(".to-btn-primary")?.focus();
  }

  /* ── the running tour: spotlight and card ─────────── */
  private showRun(): void {
    this.removeDialog();
    if (!this.spot) {
      this.spot = this.layer(document.createElement("div"), 0) as HTMLDivElement;
      this.spot.className += " to-spot";
      this.spot.dataset.off = "true";
      this.spot.setAttribute("aria-hidden", "true");
      document.body.appendChild(this.spot);
    }
    if (!this.card) {
      this.card = this.layer(document.createElement("section"), 3);
      this.card.className += " to-card";
      this.card.setAttribute("role", "region");
      this.card.setAttribute("aria-label", this.s.region);
      this.card.style.opacity = "0"; // until it is measured and placed
      this.card.addEventListener("click", this.onCardClick);
      document.body.appendChild(this.card);
      window.addEventListener("resize", this.kick);
      window.addEventListener("scroll", this.kick, { capture: true, passive: true });
      if (typeof ResizeObserver === "function") {
        this.ro = new ResizeObserver(this.kick);
        this.ro.observe(this.card);
        this.ro.observe(document.documentElement);
      }
      if (typeof MutationObserver === "function") {
        this.mo = new MutationObserver((records) => {
          for (const r of records) {
            const node = r.target instanceof Element ? r.target : r.target.parentElement;
            if (!node?.closest(".to-layer")) {
              this.kick();
              return;
            }
          }
        });
        this.mo.observe(document.body, {
          childList: true,
          subtree: true,
          attributes: true,
          attributeFilter: ["class", "style", "hidden", "open", "data-tour"],
        });
      }
    }
    this.follow();
    requestAnimationFrame(() => this.card?.querySelector<HTMLElement>("[data-primary]")?.focus({ preventScroll: true }));
  }

  private removeRun(): void {
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    clearTimeout(this.waitTimer);
    this.waitTimer = undefined;
    this.ro?.disconnect();
    this.ro = null;
    this.mo?.disconnect();
    this.mo = null;
    this.observedTarget = null;
    window.removeEventListener("resize", this.kick);
    window.removeEventListener("scroll", this.kick, true);
    this.spot?.remove();
    this.card?.remove();
    this.spot = this.card = null;
    this.box = null;
    this.target = null;
    this.scrolledFor = "";
  }

  private chapterTitle(id: string): string {
    return this.c.script.chapters.find((c) => c.id === id)?.title ?? id;
  }

  private renderCard(st: TourState, step: TourStep): void {
    if (!this.card) return;
    const s = this.s;
    const active = document.activeElement instanceof HTMLElement && this.card.contains(document.activeElement) ? document.activeElement : null;
    const focusAct = active?.dataset.act;
    const focusChapter = active?.dataset.chapter;
    this.renderedStep = step.id;
    this.target = null;
    const inChapter = st.steps.filter((x) => x.chapter === step.chapter);
    const nth = inChapter.findIndex((x) => x.id === step.id) + 1;
    const runChapters = [...new Set(st.steps.map((x) => x.chapter))];
    const pills =
      runChapters.length > 1
        ? `<nav class="to-pills" aria-label="${esc(s.chapters)}">${runChapters
            .map((c) => `<button type="button" class="to-pill" data-chapter="${esc(c)}" aria-pressed="${c === step.chapter}">${esc(this.chapterTitle(c))}</button>`)
            .join("")}</nav>`
        : "";
    const secs = stepSeconds(step, this.c.manifest, this.c.audioBase);
    const linkHref = step.link ? safeHref(step.link.href) : null;
    this.card.innerHTML =
      `<div class="to-progress" aria-hidden="true"><i style="animation-duration:${secs.toFixed(2)}s"></i></div>` +
      `<div class="to-head"><span class="to-eyebrow">${esc(s.stepOf(this.chapterTitle(step.chapter), nth, inChapter.length))}</span>` +
      `<button type="button" class="to-icon to-close" data-act="close" aria-label="${esc(s.close)}" title="${esc(s.close)} (Esc)">${ICON.close}</button></div>` +
      `<h2 class="to-title">${esc(step.title)}</h2>` +
      `<p class="to-text" aria-live="polite">${esc(step.text)}</p>` +
      (step.link && linkHref ? `<p class="to-link-row"><a class="to-link" href="${esc(linkHref)}" target="_blank" rel="noopener noreferrer">${ICON.external} ${esc(step.link.label)}<span class="to-sr"> ${esc(s.newTab)}</span></a></p>` : "") +
      `<p class="to-blocked" hidden>${esc(s.blocked)}</p>` +
      `<div class="to-controls">` +
      `<button type="button" class="to-icon" data-act="prev" aria-label="${esc(s.prev)}" title="${esc(s.prev)}"${st.index === 0 ? " disabled" : ""}>${ICON.prev}</button>` +
      `<button type="button" class="to-icon to-play" data-act="toggle" data-primary></button>` +
      `<button type="button" class="to-icon" data-act="next"></button>` +
      `<button type="button" class="to-icon" data-act="mute"></button>` +
      `</div>${pills}`;
    if (focusAct || focusChapter) {
      const sel = focusAct ? `[data-act="${CSS.escape(focusAct)}"]` : `[data-chapter="${CSS.escape(focusChapter!)}"]`;
      const keep = this.card.querySelector<HTMLButtonElement>(sel);
      (keep && !keep.disabled ? keep : this.card.querySelector<HTMLElement>("[data-primary]"))?.focus({ preventScroll: true });
    }
    this.kick();
  }

  private updateControls(st: TourState): void {
    const card = this.card;
    if (!card) return;
    const s = this.s;
    const q = <T extends HTMLElement>(sel: string) => card.querySelector<T>(sel);
    const play = q<HTMLButtonElement>('[data-act="toggle"]');
    if (play) {
      play.innerHTML = st.paused ? ICON.play : ICON.pause;
      play.setAttribute("aria-label", st.paused ? s.play : s.pause);
      play.title = st.paused ? s.play : s.pause;
    }
    const last = st.index === st.steps.length - 1;
    const next = q<HTMLButtonElement>('[data-act="next"]');
    if (next) {
      next.innerHTML = ICON.next;
      next.setAttribute("aria-label", last ? s.finish : s.next);
      next.title = last ? s.finish : s.next;
    }
    const mute = q<HTMLButtonElement>('[data-act="mute"]');
    if (mute) {
      mute.innerHTML = st.muted ? ICON.muted : ICON.sound;
      mute.setAttribute("aria-pressed", String(st.muted));
      mute.setAttribute("aria-label", st.muted ? s.unmute : s.mute);
      mute.title = st.muted ? s.unmute : s.mute;
    }
    const bar = q<HTMLElement>(".to-progress i");
    if (bar) bar.style.animationPlayState = st.paused ? "paused" : "running";
    const blocked = q<HTMLElement>(".to-blocked");
    if (blocked) blocked.hidden = !st.blocked;
    this.kick();
  }

  private onCardClick = (e: MouseEvent): void => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>("button[data-act], button[data-chapter]");
    if (!b) return;
    if (b.dataset.chapter) return this.c.goToChapter(b.dataset.chapter);
    const act = b.dataset.act;
    if (act === "close") this.c.close();
    else if (act === "prev") this.c.prev();
    else if (act === "next") this.c.next();
    else if (act === "toggle") this.c.togglePause();
    else if (act === "mute") this.c.toggleMute();
  };

  /* ── following the target ───────────────────────── */
  private insets(): Insets {
    const i = this.o.insets?.() ?? {};
    return { top: i.top ?? 0, bottom: i.bottom ?? 0, left: i.left ?? 0, right: i.right ?? 0 };
  }

  private kick = (): void => {
    this.settleUntil = Math.max(this.settleUntil, Date.now() + 450);
    clearTimeout(this.waitTimer);
    this.waitTimer = undefined;
    if (!this.raf && this.card) this.raf = requestAnimationFrame(this.frame);
  };

  /** Keep the spotlight and the card on the element as the layout moves, settling to idle when nothing changes. */
  private follow(): void {
    this.kick();
  }

  private observeTarget(el: HTMLElement | null): void {
    if (el === this.observedTarget) return;
    if (this.observedTarget && this.ro) this.ro.unobserve(this.observedTarget);
    this.observedTarget = el;
    if (el && this.ro) this.ro.observe(el);
  }

  private frame = (): void => {
    this.raf = 0;
    const st = this.c.getState();
    const step = st.steps[st.index];
    if (st.stage !== "run" || !step || !this.card || !this.spot) return;

    let el = this.target;
    let rect: DOMRect | null = null;
    if (el && el.isConnected && getComputedStyle(el).visibility !== "hidden") {
      const r = el.getBoundingClientRect();
      if (r.width > 1 && r.height > 1) rect = r;
    }
    if (!rect) {
      el = findTarget(step.spot);
      this.target = el;
      rect = el ? el.getBoundingClientRect() : null;
    }
    this.observeTarget(el);

    const vp = { w: window.innerWidth, h: window.innerHeight };
    const inset = this.insets();
    const size = { w: this.card.offsetWidth, h: this.card.offsetHeight };
    const narrow = matches(this.o.narrowQuery ?? "(max-width: 640px)");
    let box: Box | null = null;
    if (el && rect) {
      // An element of the fixed header or a drawer is not behind them: no inset applies, and the page stays put.
      const own = inPanel(el);
      if (this.scrolledFor !== step.id) {
        this.scrolledFor = step.id;
        const behavior = reducedMotion() ? "auto" : "smooth";
        const by = own ? null : scrollDelta({ x: rect.left, y: rect.top, w: rect.width, h: rect.height }, size, vp, inset, narrow);
        const across = own ? 0 : revealAcross(el, vp, behavior);
        const hidden = own && clipped(el, vp);
        const taller = own && scrollers(el, "Y").some((p) => el!.offsetHeight > p.clientHeight);
        if (hidden) el.scrollIntoView({ block: taller ? "start" : "center", inline: "nearest", behavior });
        else if (by !== null || across) window.scrollBy({ top: by ?? 0, left: across, behavior });
        if (hidden || by !== null || across) {
          this.settleUntil = Math.max(this.settleUntil, Date.now() + 600);
          rect = el.getBoundingClientRect();
        }
      }
      const pad = this.o.padding ?? 6;
      // Ring only the part of the element that is on screen.
      const x1 = Math.max(rect.left, 4);
      const y1 = Math.max(rect.top, own ? 4 : inset.top + 4);
      const x2 = Math.min(rect.right, vp.w - 4);
      const y2 = Math.min(rect.bottom, vp.h - 4);
      if (x2 - x1 > 4 && y2 - y1 > 4) box = { x: Math.round(x1 - pad), y: Math.round(y1 - pad), w: Math.round(x2 - x1 + pad * 2), h: Math.round(y2 - y1 + pad * 2) };
      if (box) box = fitRing(box, size, vp, inset, narrow);
    }
    let moved = false;
    if (!sameBox(box, this.box)) {
      moved = true;
      this.box = box;
      this.spot.dataset.off = box ? "false" : "true";
      if (box) Object.assign(this.spot.style, { left: `${box.x}px`, top: `${box.y}px`, width: `${box.w}px`, height: `${box.h}px` });
    }
    const p = placeCard(box, size, vp, inset, narrow);
    const t = `translate(${Math.round(p.x)}px, ${Math.round(p.y)}px)`;
    if (this.card.style.transform !== t) {
      moved = true;
      this.card.style.transform = t;
    }
    if (this.card.style.opacity) requestAnimationFrame(() => this.card && (this.card.style.opacity = ""));
    const now = Date.now();
    if (moved) this.settleUntil = Math.max(this.settleUntil, now + 300);
    if (now < this.settleUntil) {
      this.raf = requestAnimationFrame(this.frame);
    } else if (step.spot && !el) {
      // Waiting for a late-mounted or media-query-revealed element without spinning at 60fps.
      this.waitTimer = setTimeout(this.kick, 250);
    }
  };

  /* ── keyboard and visibility ─────────────────────── */
  private onKey = (e: KeyboardEvent): void => {
    const st = this.c.getState();
    if (st.stage === "closed") return;
    if (e.key === "Escape") {
      // Before the page's own Esc handlers (sheets, menus) see it.
      e.preventDefault();
      e.stopPropagation();
      this.c.close();
      return;
    }
    const t = e.target as HTMLElement | null;
    const typing = !!t && (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable);
    if (st.stage !== "run" || typing || e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.key === "ArrowRight") {
      e.preventDefault();
      this.c.next();
    } else if (e.key === "ArrowLeft") {
      e.preventDefault();
      this.c.prev();
    }
  };

  /** A hidden tab pauses the tour. */
  private onHide = (): void => {
    if (document.hidden && this.c.getState().stage === "run") this.c.setPaused(true);
  };

  /** Measure again now (after your layout changed in a way the overlay cannot see). */
  refresh(): void {
    this.target = null;
    this.kick();
  }

  destroy(): void {
    this.unsub();
    this.detach();
  }
}
