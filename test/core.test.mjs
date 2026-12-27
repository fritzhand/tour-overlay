import { test } from "node:test";
import assert from "node:assert/strict";
import { takeOf, hasVoice, safeHref, readingMs, stepSeconds, duration, chaptersFor, runFrom, samePage, matchPage, fillPage, parseTourParam, withoutTourParam, placeCard, scrollDelta, fitRing, nearestDelta, DWELL_S } from "../dist/core.js";
import { script, manifest } from "./fixtures.mjs";

const step = (id) => script.steps.find((s) => s.id === id);

test("a take plays only when its hash matches the step", () => {
  assert.deepEqual(takeOf(step("b1"), manifest), { url: "/tour/voice/b1.mp3?v=h-b1", seconds: 4.2 });
  assert.equal(takeOf(step("b2"), manifest), null, "stale take");
  assert.equal(takeOf(step("w1"), manifest), null, "no take");
  assert.equal(takeOf(step("b1"), null), null, "no manifest");
  assert.equal(takeOf(step("b1"), manifest, "https://cdn.example.com/v/").url, "https://cdn.example.com/v/b1.mp3?v=h-b1");
  assert.equal(takeOf(step("b1"), manifest, "https://cdn.example.com/v").url, "https://cdn.example.com/v/b1.mp3?v=h-b1");
});

test("safeHref permits web URLs and site paths, rejecting unsafe schemes", () => {
  assert.equal(safeHref("https://example.com/docs"), "https://example.com/docs");
  assert.equal(safeHref("/settings"), "/settings");
  assert.equal(safeHref("#billing"), "#billing");
  assert.equal(safeHref("./guide.html"), "./guide.html");
  assert.equal(safeHref("javascript:alert(1)"), null);
  assert.equal(safeHref("data:text/html,<script>alert(1)</script>"), null);
  assert.equal(safeHref("//evil.example/x"), null);
  assert.equal(safeHref(""), null);
});

test("reading pace stays between 3 and 40 seconds", () => {
  assert.equal(readingMs(""), 3000);
  assert.equal(readingMs("one two three four five"), 3400);
  assert.equal(readingMs("word ".repeat(500)), 40000);
  assert.equal(stepSeconds(step("b1"), manifest), 4.2 + DWELL_S);
});

test("durations read the way a person says them", () => {
  assert.equal(duration(4), "10 seconds");
  assert.equal(duration(44), "40 seconds");
  assert.equal(duration(95), "2 minutes");
  assert.equal(duration(60 * 3.2), "3 minutes");
});

test("audiences: a chapter with no audience is open to all", () => {
  assert.deepEqual(chaptersFor(script, "member").map((c) => c.id), ["basics", "billing", "help"]);
  assert.deepEqual(chaptersFor(script, "visitor").map((c) => c.id), ["welcome", "help"]);
  assert.equal(chaptersFor(script, null).length, 4);
});

test("a run plays its chapter and the later ones its audience can reach", () => {
  assert.deepEqual(runFrom(script, "basics").map((s) => s.id), ["b1", "b2", "p1", "h1"]);
  assert.deepEqual(runFrom(script, "billing").map((s) => s.id), ["p1", "h1"]);
  assert.deepEqual(runFrom(script, "welcome").map((s) => s.id), ["w1", "h1"]);
  assert.deepEqual(runFrom(script, "help", "visitor").map((s) => s.id), ["h1"]);
  assert.deepEqual(runFrom(script, "nope"), []);
});

test("page matching ignores trailing slashes and needs the step's query", () => {
  assert.ok(samePage("/app", "/app/", ""));
  assert.ok(samePage(undefined, "/anything", ""));
  assert.ok(samePage("/settings?tab=billing", "/settings", "?x=1&tab=billing"));
  assert.ok(!samePage("/settings?tab=billing", "/settings", "?tab=team"));
  assert.ok(!samePage("/app", "/", ""));
});

test("page patterns: :name segments match one segment and give its value", () => {
  assert.deepEqual(matchPage("/projects/:id", "/projects/42", ""), { id: "42" });
  assert.deepEqual(matchPage("/projects/:id/edit", "/projects/42/edit/", ""), { id: "42" });
  assert.deepEqual(matchPage("/projects/:id?tab=files", "/projects/7", "?tab=files"), { id: "7" });
  assert.equal(matchPage("/projects/:id?tab=files", "/projects/7", "?tab=team"), null);
  assert.equal(matchPage("/projects/:id", "/projects", ""), null, "the segment must be there");
  assert.equal(matchPage("/projects/:id", "/projects/42/edit", ""), null, "and only one segment");
  assert.equal(matchPage("/projects/:id", "/teams/42", ""), null);
  assert.deepEqual(matchPage("/app", "/app", ""), {});
  assert.deepEqual(matchPage(undefined, "/anything", ""), {});
  assert.ok(samePage("/projects/:id", "/projects/abc", ""));
  assert.equal(fillPage("/projects/:id/edit?tab=files", { id: "42" }), "/projects/42/edit?tab=files");
  assert.equal(fillPage("/projects/:id", { id: "a b/c" }), "/projects/a%20b%2Fc");
  assert.equal(fillPage("/projects/:id", {}), null, "no value: nowhere to go");
  const encoded = matchPage("/projects/:id", "/projects/caf%C3%A9%20bar", "");
  assert.deepEqual(encoded, { id: "café bar" }, "values are decoded");
  assert.equal(fillPage("/projects/:id/files", encoded), "/projects/caf%C3%A9%20bar/files", "and encoded once on the way out");
  assert.deepEqual(matchPage("/projects/:id", "/projects/100%", ""), { id: "100%" }, "a malformed escape is kept as it is");
  assert.equal(fillPage("/settings", {}), "/settings");
});

test("hasVoice: true only when some step has a current take", () => {
  assert.equal(hasVoice(script, manifest), true);
  assert.equal(hasVoice(script, null), false);
  assert.equal(hasVoice(script, { takes: { b1: { hash: "OLD", seconds: 3 } } }), false, "a stale take is no voice");
});

test("?tour opens the launcher; ?tour=<chapter> aims it", () => {
  const ids = script.chapters.map((c) => c.id);
  assert.deepEqual(parseTourParam("", ids), { open: false, chapter: null });
  assert.deepEqual(parseTourParam("?tour", ids), { open: true, chapter: null });
  assert.deepEqual(parseTourParam("?tour=billing", ids), { open: true, chapter: "billing" });
  assert.deepEqual(parseTourParam("?tour=nope", ids), { open: true, chapter: null });
  assert.deepEqual(parseTourParam("?guide=help", ids, "guide"), { open: true, chapter: "help" });
  assert.equal(withoutTourParam("?a=1&tour=x"), "?a=1");
  assert.equal(withoutTourParam("?tour"), "");
});

const vp = { w: 1280, h: 800 };
const card = { w: 400, h: 180 };
const inset = { top: 0, bottom: 0, left: 0, right: 0 };
const hits = (p, t) => p.x < t.x + t.w && t.x < p.x + card.w && p.y < t.y + t.h && t.y < p.y + card.h;

test("the card sits beside the target and never covers it", () => {
  for (const t of [
    { x: 40, y: 40, w: 200, h: 40 },
    { x: 1000, y: 700, w: 200, h: 60 },
    { x: 500, y: 300, w: 300, h: 200 },
    { x: 0, y: 0, w: 1280, h: 120 },
  ]) {
    const p = placeCard(t, card, vp, inset, false);
    assert.ok(!hits(p, t), `covers ${JSON.stringify(t)}`);
    assert.ok(p.x >= 0 && p.y >= 0 && p.x + card.w <= vp.w && p.y + card.h <= vp.h, "on screen");
  }
});

test("a target in the lower half puts the card above it", () => {
  const t = { x: 500, y: 600, w: 200, h: 60 };
  assert.ok(placeCard(t, card, vp, inset, false).y + card.h <= t.y);
});

test("no target, or no room: dock bottom center, clear of the insets", () => {
  assert.deepEqual(placeCard(null, card, vp, { ...inset, bottom: 64 }, false), { x: 440, y: 800 - 64 - 180 - 12 });
  const huge = { x: 0, y: 0, w: 1280, h: 800 };
  assert.equal(placeCard(huge, card, vp, inset, false).y, 800 - 180 - 12);
});

test("narrow screens: full width, top when the target is low", () => {
  const phone = { w: 390, h: 844 };
  const c = { w: 366, h: 200 };
  assert.equal(placeCard({ x: 10, y: 700, w: 100, h: 40 }, c, phone, { ...inset, top: 20 }, true).y, 32);
  assert.equal(placeCard({ x: 10, y: 100, w: 100, h: 40 }, c, phone, inset, true).y, 844 - 200 - 12);
});

test("scrolling makes room for the card under the element, and leaves a step that already fits alone", () => {
  const vp = { w: 1280, h: 800 };
  const inset = { top: 64, bottom: 0, left: 0, right: 0 };
  const card = { w: 400, h: 240 };
  // Fits with the card: the two are centered together, and the card then covers nothing.
  const el = { x: 100, y: 1200, w: 1000, h: 300 };
  const by = scrollDelta(el, card, vp, inset);
  const after = { ...el, y: el.y - by };
  const p = placeCard(after, card, vp, inset, false);
  assert.ok(after.y >= 64 && p.y >= after.y + after.h && p.y + card.h <= 800);
  // On screen, but the card would land on it: it moves.
  assert.notEqual(scrollDelta({ ...el, y: 280, h: 330 }, card, vp, inset), null);
  // Already fine.
  assert.equal(scrollDelta({ ...el, y: 100, h: 200 }, card, vp, inset), null);
  // Taller than the window: from its top.
  assert.equal(scrollDelta({ ...el, y: 2000, h: 3000 }, card, vp, inset), 2000 - 64 - 12);
});

test("the ring on a tall element stops above the card, and other rings keep their size", () => {
  const vp = { w: 1280, h: 800 };
  const inset = { top: 64, bottom: 0, left: 0, right: 0 };
  const card = { w: 400, h: 200 };
  const tall = fitRing({ x: 0, y: 70, w: 900, h: 726 }, card, vp, inset);
  assert.ok(tall.y + tall.h <= 800 - 200 - 12);
  const small = { x: 0, y: 300, w: 300, h: 80 };
  assert.deepEqual(fitRing(small, card, vp, inset), small);
  // A tall sidebar leaves room for the card beside it: nothing to cut.
  const side = { x: 0, y: 70, w: 260, h: 726 };
  assert.deepEqual(fitRing(side, card, vp, inset), side);
});

test("on a short screen the ring is still trimmed, so the top of a tall element stays in sight", () => {
  const vp = { w: 390, h: 480 };
  const inset = { top: 64, bottom: 0, left: 0, right: 0 };
  const card = { w: 366, h: 280 };
  const ring = fitRing({ x: 6, y: 70, w: 378, h: 412 }, card, vp, inset, true);
  const p = placeCard(ring, card, vp, inset, true);
  assert.ok(ring.h > 48 && p.y >= ring.y + ring.h, "the card docks under the ring");
  // No room at all: the ring keeps its first 48 px, and the card stays at the bottom.
  const tiny = fitRing({ x: 6, y: 70, w: 378, h: 300 }, card, { w: 390, h: 380 }, inset, true);
  assert.equal(tiny.h, 48);
  assert.equal(placeCard(tiny, card, { w: 390, h: 380 }, inset, true).y, 380 - 280 - 12);
});

test("nearestDelta scrolls the shortest way, and shows the start of what does not fit", () => {
  assert.equal(nearestDelta(100, 200, 0, 800), 0);
  assert.equal(nearestDelta(1500, 200, 0, 800), 900);
  assert.equal(nearestDelta(-300, 200, 0, 800), -300);
  assert.equal(nearestDelta(50, 1200, 0, 800), 50);
  assert.equal(nearestDelta(0, 1200, 0, 800), 0);
});
