/* The pure part of the tour: the script's shapes, voice takes, timing, which steps a run
   plays, page matching, and where the card goes. No DOM and no timers here, so every
   function is unit-tested with made-up data (test/core.test.mjs). */

/** A link a step's card shows. It opens in a new tab. */
export interface TourLink {
  href: string;
  label: string;
}

export interface TourChapter {
  id: string;
  title: string;
  /** Who can reach this chapter, for example "visitor" or "member". Optional. */
  audience?: string;
}

export interface TourStep {
  /** Unique, stable. It names the voice file: <audioBase><id>.mp3. */
  id: string;
  chapter: string;
  /** The card's heading. */
  title: string;
  /** What the card shows: the narration's words. Captions are always on. */
  text: string;
  /** What the voice speaks, when it differs from `text` (pronunciation). Added by `tour-overlay build`. */
  say?: string;
  /** Identifies the spoken words and the voice. A take plays only when its hash matches. Added by `tour-overlay build`. */
  hash?: string;
  /** The page the step runs on: a path, optionally with a query ("/settings?tab=team"). Omit for "wherever the tour is". */
  page?: string;
  /** The element to spotlight: a `data-tour` name, or a list of names (the first one visible wins). */
  spot?: string | string[];
  /** Free-form data your `onStep` hook reads to put the app in the state this step describes. */
  scene?: unknown;
  link?: TourLink;
}

export interface TourEnd {
  title?: string;
  text?: string;
  /** Buttons on the closing card. The first `primary` one gets focus. */
  actions?: { href: string; label: string; primary?: boolean; newTab?: boolean }[];
}

export interface TourScript {
  /** The voice the takes were made with. Part of every step's hash. */
  voice?: { engine: string; voice: string; speed: number };
  /** The launcher's heading. */
  title?: string;
  /** One or two sentences on what the tour covers. */
  lede?: string;
  /** Small print under the launcher's buttons (for example, that the voice is synthetic). */
  note?: string;
  chapters: TourChapter[];
  steps: TourStep[];
  end?: TourEnd;
}

export interface VoiceManifest {
  voice?: { engine: string; voice: string; speed: number };
  takes: Record<string, { hash: string; seconds: number }>;
}

export interface Take {
  url: string;
  seconds: number;
}

/** The pause after a step's voice ends, before the next step. */
export const DWELL_S = 0.7;

/**
 * The take for a step, or null. A take plays only when it was made from exactly the
 * step's spoken words and voice (the hashes match). The `?v=` is the hash, so a line
 * spoken again is never served from a stale cache.
 */
export function takeOf(step: TourStep, manifest: VoiceManifest | null | undefined, audioBase = "/tour/voice/"): Take | null {
  const t = manifest?.takes?.[step.id];
  if (!t || !step.hash || t.hash !== step.hash || !(t.seconds > 0)) return null;
  const base = audioBase.endsWith("/") ? audioBase : `${audioBase}/`;
  return { url: `${base}${encodeURIComponent(step.id)}.mp3?v=${t.hash}`, seconds: t.seconds };
}

/** Does any step have a take to play? Without one the tour is captions only, and says so. */
export function hasVoice(script: TourScript, manifest: VoiceManifest | null | undefined): boolean {
  return script.steps.some((s) => takeOf(s, manifest) !== null);
}

/** Allows safe link targets (https, http, site-relative paths, hashes); rejects javascript:, data:, protocol-relative //. */
export function safeHref(href: string | null | undefined): string | null {
  const s = String(href ?? "").trim();
  if (!s || s.startsWith("//")) return null;
  if (s.startsWith("/") || s.startsWith("#") || s.startsWith("./") || s.startsWith("../")) return s;
  try {
    const p = new URL(s).protocol;
    return p === "https:" || p === "http:" ? s : null;
  } catch {
    return null;
  }
}

/** How long a line takes to read, when there is no take to play. Between 3 and 40 seconds. */
export function readingMs(text: string): number {
  const words = String(text ?? "").trim().split(/\s+/).filter(Boolean).length;
  return Math.min(40_000, Math.max(3_000, 1_500 + words * 380));
}

/** Seconds a step runs: its take, or reading pace, plus the pause after it. */
export function stepSeconds(step: TourStep, manifest?: VoiceManifest | null, audioBase?: string): number {
  const t = takeOf(step, manifest, audioBase);
  return (t ? t.seconds : readingMs(step.say || step.text) / 1000) + DWELL_S;
}

export function chapterSeconds(script: TourScript, chapter: string, manifest?: VoiceManifest | null): number {
  return script.steps.filter((s) => s.chapter === chapter).reduce((n, s) => n + stepSeconds(s, manifest), 0);
}

/** "40 seconds", "2 minutes": rounded the way a person says it. */
export function duration(seconds: number): string {
  if (seconds < 90) return `${Math.max(10, Math.round(seconds / 10) * 10)} seconds`;
  const m = Math.round(seconds / 60);
  return `${m} minute${m === 1 ? "" : "s"}`;
}

/** The chapters an audience can reach, in order. With no audience, every chapter. A chapter with no audience is open to all. */
export function chaptersFor(script: TourScript, audience?: string | null): TourChapter[] {
  if (!audience) return script.chapters;
  return script.chapters.filter((c) => !c.audience || c.audience === audience);
}

/**
 * The steps a run plays when it starts at `chapter`: that chapter and the ones after it
 * that the same audience can reach. Empty for an unknown chapter.
 */
export function runFrom(script: TourScript, chapter: string, audience?: string | null): TourStep[] {
  const reach = chaptersFor(script, audience ?? script.chapters.find((c) => c.id === chapter)?.audience);
  const from = reach.findIndex((c) => c.id === chapter);
  if (from < 0) return [];
  const wanted = new Set(reach.slice(from).map((c) => c.id));
  return script.steps.filter((s) => wanted.has(s.chapter));
}

/**
 * Does the current location show a step's page? Returns the values of the page's `:name`
 * segments ("/projects/:id" on "/projects/42" gives { id: "42" }), or null when it does
 * not match. A `:name` segment matches any one non-empty segment. Trailing slashes do not
 * matter; a query in the step's page must be present.
 */
export function matchPage(stepPage: string | undefined, pathname: string, search = ""): Record<string, string> | null {
  if (!stepPage) return {};
  const parts = (p: string) => p.split("/").filter(Boolean);
  const [path, query = ""] = stepPage.split("?");
  const want = parts(path);
  const have = parts(pathname);
  if (want.length !== have.length) return null;
  const params: Record<string, string> = {};
  for (let i = 0; i < want.length; i++) {
    if (want[i].startsWith(":") && want[i].length > 1) params[want[i].slice(1)] = decodeSegment(have[i]);
    else if (want[i] !== have[i]) return null;
  }
  if (query) {
    const have = new URLSearchParams(search);
    for (const [k, v] of new URLSearchParams(query)) if (have.get(k) !== v) return null;
  }
  return params;
}

/* A location's path is URL-encoded; keep the decoded value so fillPage encodes it once. */
function decodeSegment(seg: string): string {
  try {
    return decodeURIComponent(seg);
  } catch {
    return seg;
  }
}

/** Does the current location already show a step's page? See matchPage. */
export function samePage(stepPage: string | undefined, pathname: string, search = ""): boolean {
  return matchPage(stepPage, pathname, search) !== null;
}

/**
 * The address to go to for a step's page, with its `:name` segments filled from `params`.
 * Null when a segment has no value: the tour cannot know which record to open.
 */
export function fillPage(stepPage: string, params: Record<string, string>): string | null {
  let missing = false;
  const [path, query] = stepPage.split("?");
  const filled = path.replace(/\/:([^/]+)/g, (_, k: string) => {
    if (params[k] === undefined) missing = true;
    return `/${encodeURIComponent(params[k] ?? "")}`;
  });
  if (missing) return null;
  return query === undefined ? filled : `${filled}?${query}`;
}

/** `?tour` opens the launcher; `?tour=<chapter>` aims its Start at that chapter. */
export function parseTourParam(search: string | null | undefined, chapters: string[], param = "tour"): { open: boolean; chapter: string | null } {
  const p = new URLSearchParams(search ?? "");
  if (!p.has(param)) return { open: false, chapter: null };
  const v = p.get(param) || "";
  return { open: true, chapter: chapters.includes(v) ? v : null };
}

/** The search string without the tour parameter. */
export function withoutTourParam(search: string, param = "tour"): string {
  const p = new URLSearchParams(search);
  p.delete(param);
  const s = p.toString();
  return s ? `?${s}` : "";
}

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Space the card keeps clear at each edge: a fixed header, a bottom navigation, side panels. */
export interface Insets {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

export const NO_INSETS: Insets = { top: 0, bottom: 0, left: 0, right: 0 };

const MARGIN = 12;
const GAP = 14;
const MIN_RING = 48;

/**
 * How far to scroll so a step's element and the card can both be seen, or null when they
 * already can. The element goes high enough for the card to fit under it, the two centered
 * together. One that leaves the card no room is shown from its top: the middle of a long
 * list says nothing about what the list is.
 */
export function scrollDelta(el: Box, card: { w: number; h: number }, vp: { w: number; h: number }, inset: Insets = NO_INSETS, narrow = false): number | null {
  const seen = el.y >= inset.top && el.y + el.h <= vp.h - inset.bottom;
  if (seen && !overlaps({ ...placeCard(el, card, vp, inset, narrow), w: card.w, h: card.h }, el)) return null;
  const spare = vp.h - inset.top - inset.bottom - MARGIN * 2 - GAP - card.h - el.h;
  // A phone's card is docked at the bottom, so there the element is centered in what is left above it.
  const top = inset.top + MARGIN + Math.max(0, spare / 2);
  const by = Math.round(el.y - top);
  return Math.abs(by) < 2 ? null : by;
}

/**
 * Shortens the ring on an element the card would cover, so the card docks under it and not on
 * it. On a very short screen the ring keeps its first 48 px, and the card may touch that: the
 * top of the element still shows.
 */
export function fitRing(ring: Box, card: { w: number; h: number }, vp: { w: number; h: number }, inset: Insets = NO_INSETS, narrow = false): Box {
  const high = ring.y < inset.top + (vp.h - inset.top) * 0.25;
  if (!high || !overlaps({ ...placeCard(ring, card, vp, inset, narrow), w: card.w, h: card.h }, ring)) return ring;
  const room = Math.max(MIN_RING, vp.h - inset.bottom - card.h - MARGIN - GAP - ring.y);
  return ring.h > room ? { ...ring, h: room } : ring;
}

/**
 * How far to scroll a box so that a stretch of it, `size` long from `start`, lies between `from`
 * and `to`: the shortest way, 0 when it already does. A stretch longer than the box shows its start.
 */
export function nearestDelta(start: number, size: number, from: number, to: number): number {
  if (start < from || size > to - from) return start - from;
  return Math.max(0, start + size - to);
}

const overlaps = (a: Box, b: Box) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), Math.max(lo, hi));

/**
 * Where the card goes.
 *
 * Wide screens: beside the element being pointed at (below, above, right or left,
 * whichever fits inside the free area and does not cover it), trying the far side of
 * the screen first for an element in the lower half. With nothing to point at, or no
 * room, it docks bottom center. Narrow screens: the card spans the width, docked at
 * the bottom, or at the top when the element sits in the lower half.
 */
export function placeCard(target: Box | null, card: { w: number; h: number }, vp: { w: number; h: number }, inset: Insets = NO_INSETS, narrow = false): { x: number; y: number } {
  const bottomY = vp.h - inset.bottom - card.h - MARGIN;
  const topY = inset.top + MARGIN;
  if (narrow) {
    const low = !!target && target.y + target.h / 2 > (vp.h - inset.bottom + inset.top) / 2;
    return { x: Math.max(0, (vp.w - card.w) / 2), y: low ? topY : bottomY };
  }
  const free = vp.w - inset.left - inset.right;
  const dock = { x: free >= card.w ? inset.left + (free - card.w) / 2 : Math.max(MARGIN, (vp.w - card.w) / 2), y: bottomY };
  if (!target) return dock;

  const lowerHalf = target.y + target.h / 2 > vp.h / 2;
  const minX = inset.left + MARGIN;
  const maxX = vp.w - inset.right - card.w - MARGIN;
  const minY = topY;
  const maxY = vp.h - inset.bottom - card.h - MARGIN;
  const cx = clamp(target.x + target.w / 2 - card.w / 2, minX, maxX);
  const cy = clamp(target.y + target.h / 2 - card.h / 2, minY, maxY);
  const sides = {
    below: { x: cx, y: target.y + target.h + GAP },
    above: { x: cx, y: target.y - card.h - GAP },
    right: { x: target.x + target.w + GAP, y: cy },
    left: { x: target.x - card.w - GAP, y: cy },
  };
  const order = lowerHalf ? (["above", "left", "right", "below"] as const) : (["below", "right", "left", "above"] as const);
  for (const side of order) {
    const p = sides[side];
    const inside = p.x >= minX && p.y >= minY && p.x <= maxX && p.y <= maxY;
    if (inside && !overlaps({ ...p, w: card.w, h: card.h }, target)) return p;
  }
  return dock;
}
