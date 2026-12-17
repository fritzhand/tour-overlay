/* tour-overlay: narrated, captioned product tours with a spotlight overlay.

     import { createTour } from "tour-overlay";
     const tour = createTour({ script, manifest });
     button.onclick = () => tour.open();

   createTour wires a headless TourController to the DOM overlay, adds the stylesheet,
   opens the launcher from ?tour or ?tour=<chapter>, picks up a run that moved to this
   page, and opens the launcher from any element with a data-tour-open attribute. */
import { TourController, type ControllerOptions, type TourState, type TourStage, type TourEvent } from "./controller.js";
import { TourOverlay, type OverlayOptions } from "./overlay.js";
import { parseTourParam, withoutTourParam } from "./core.js";
import { CSS_TEXT } from "./styles.js";

export * from "./core.js";
export { TourController, TourOverlay };
export type { ControllerOptions, OverlayOptions, TourState, TourStage, TourEvent };
export { DEFAULT_STRINGS, findTarget, type TourStrings } from "./overlay.js";
export { StepPlayer, Clock } from "./player.js";

export interface CreateTourOptions extends ControllerOptions, OverlayOptions {
  /** The URL parameter that opens the launcher. Default "tour"; false turns it off. */
  urlParam?: string | false;
  /** Add the default stylesheet to the page. Default true. Set false if you load tour-overlay.css yourself. */
  injectStyles?: boolean;
  /** Who is looking, for chapters with an audience. A function, so it can change (signed in or out). */
  audience?: () => string | null;
}

export interface Tour {
  controller: TourController;
  overlay: TourOverlay;
  /** Open the launcher, aimed at a chapter. */
  open(chapter?: string | null): void;
  /** Start running at once. Call it inside a click, so the narration may play. */
  start(chapter?: string | null): void;
  /** First-visit offer: opens the launcher once, unless that chapter was seen or offers are off. */
  offer(chapter?: string | null): boolean;
  close(): void;
  next(): void;
  prev(): void;
  pause(): void;
  play(): void;
  toggleMute(): void;
  getState(): TourState;
  subscribe(fn: () => void): () => void;
  hasSeen(chapter: string): boolean;
  resetSeen(): void;
  setAutoOffer(on: boolean): void;
  /** Measure again (after a layout change the overlay cannot see). */
  refresh(): void;
  destroy(): void;
}

function injectStyles(): void {
  if (typeof document === "undefined" || document.getElementById("tour-overlay-styles")) return;
  const style = document.createElement("style");
  style.id = "tour-overlay-styles";
  style.textContent = CSS_TEXT;
  // First in <head>, so the page's own rules override the defaults.
  document.head.insertBefore(style, document.head.firstChild);
}

export function createTour(options: CreateTourOptions): Tour {
  if (options.injectStyles !== false) injectStyles();
  const controller = new TourController(options);
  const overlay = new TourOverlay(controller, options);
  const audience = () => options.audience?.() ?? null;

  const tour: Tour = {
    controller,
    overlay,
    open: (chapter = null) => controller.open(chapter, { audience: audience() }),
    start: (chapter = null) => controller.start(chapter, { audience: audience() }),
    offer: (chapter = null) => controller.offer(chapter, { audience: audience() }),
    close: controller.close,
    next: controller.next,
    prev: controller.prev,
    pause: () => controller.setPaused(true),
    play: () => controller.setPaused(false),
    toggleMute: controller.toggleMute,
    getState: controller.getState,
    subscribe: controller.subscribe,
    hasSeen: (c) => controller.hasSeen(c),
    resetSeen: () => controller.resetSeen(),
    setAutoOffer: controller.setAutoOffer,
    refresh: () => overlay.refresh(),
    destroy: () => {
      if (typeof document !== "undefined") document.removeEventListener("click", onOpenClick);
      overlay.destroy();
      controller.destroy();
    },
  };

  // Any element with data-tour-open opens the launcher; its value, if any, names the chapter.
  const onOpenClick = (e: MouseEvent) => {
    const el = (e.target as Element | null)?.closest?.("[data-tour-open]");
    if (!el) return;
    e.preventDefault();
    tour.open(el.getAttribute("data-tour-open") || null);
  };
  if (typeof document !== "undefined") document.addEventListener("click", onOpenClick);

  if (typeof location !== "undefined" && !controller.resume() && options.urlParam !== false) {
    const param = options.urlParam || "tour";
    const { open, chapter } = parseTourParam(location.search, controller.script.chapters.map((c) => c.id), param);
    if (open) {
      tour.open(chapter);
      try {
        history.replaceState(history.state, "", location.pathname + withoutTourParam(location.search, param) + location.hash);
      } catch {
        /* sandboxed */
      }
    }
  }
  return tour;
}
