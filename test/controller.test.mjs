import { test, mock } from "node:test";
import assert from "node:assert/strict";
import { TourController } from "../dist/controller.js";
import { script, manifest } from "./fixtures.mjs";

/* An in-memory Storage, so the controller's seen, muted and offer settings can be read back. */
function memoryStorage() {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), clear: () => m.clear(), _m: m };
}
globalThis.localStorage = memoryStorage();
globalThis.sessionStorage = memoryStorage();

function make(extra = {}, at = "/app") {
  localStorage.clear();
  sessionStorage.clear();
  const events = [];
  const steps = [];
  let page = { pathname: at, search: "" };
  const navigated = [];
  const c = new TourController({
    script,
    manifest,
    location: () => page,
    navigate: (p) => {
      navigated.push(p);
      const [pathname, q = ""] = p.split("?");
      page = { pathname, search: q ? `?${q}` : "" };
    },
    onEvent: (e) => events.push(e),
    onStep: (s) => steps.push(s.id),
    ...extra,
  });
  return { c, events, steps, navigated };
}

test("open aims the launcher at a chapter the audience can reach", () => {
  const { c } = make();
  c.open("billing", { audience: "member" });
  assert.equal(c.getState().stage, "launch");
  assert.equal(c.getState().startAt, "billing");
  c.open("welcome", { audience: "member" });
  assert.equal(c.getState().startAt, "basics", "falls back to the audience's first chapter");
});

test("a run steps forward and back, calls onStep, and navigates between pages", () => {
  const { c, steps, navigated, events } = make();
  c.start("basics", { audience: "member" });
  assert.equal(c.getState().stage, "run");
  assert.deepEqual(c.getState().steps.map((s) => s.id), ["b1", "b2", "p1", "h1"]);
  c.next();
  c.next();
  assert.equal(c.step.id, "p1");
  assert.deepEqual(navigated, ["/settings?tab=billing"]);
  c.prev();
  assert.equal(c.step.id, "b2");
  assert.deepEqual(steps, ["b1", "b2", "p1", "b2"]);
  assert.deepEqual(navigated, ["/settings?tab=billing", "/app"]);
  assert.equal(events[0].type, "start");
  c.close();
});

test("finishing shows the closing card and marks the chapter seen", () => {
  const { c, events } = make();
  c.start("billing", { audience: "member" });
  c.next();
  c.next();
  assert.equal(c.getState().stage, "end");
  assert.ok(c.hasSeen("billing"));
  assert.ok(c.hasSeen("help"), "every chapter the run played");
  assert.ok(!c.hasSeen("basics"));
  assert.equal(events.at(-1).type, "complete");
});

test("the first-visit offer opens once, and never after the tour was closed", () => {
  const { c } = make();
  assert.equal(c.offer("basics", { audience: "member" }), true);
  c.close();
  assert.equal(c.offer("basics", { audience: "member" }), false);
  c.resetSeen();
  assert.equal(c.offer("basics", { audience: "member" }), true, "the offered chapter is marked even when another is started");
  c.start("billing", { audience: "member" });
  c.close();
  assert.ok(c.hasSeen("basics"));
  c.resetSeen();
  c.setAutoOffer(false);
  assert.equal(c.offer("basics", { audience: "member" }), false, "offers turned off");
});

test("pause, mute and chapter jumps", () => {
  const { c } = make();
  c.start("basics", { audience: "member" });
  c.togglePause();
  assert.equal(c.getState().paused, true);
  c.togglePause();
  assert.equal(c.getState().paused, false);
  c.toggleMute();
  assert.equal(c.getState().muted, true);
  assert.equal(localStorage.getItem("tour:muted"), "1", "mute is remembered");
  c.goToChapter("help");
  assert.equal(c.step.id, "h1");
  c.close();
});

/* Node's mock clock does not fire a timer set inside the same tick, so time moves in small steps. */
const advance = (ms) => {
  for (let t = 0; t < ms; t += 50) mock.timers.tick(Math.min(50, ms - t));
};

test("with no take, a step advances on its own at reading pace", () => {
  mock.timers.enable({ apis: ["setTimeout", "Date"] });
  try {
    const { c } = make();
    c.start("welcome", { audience: "visitor" });
    assert.equal(c.step.id, "w1");
    advance(2999);
    assert.equal(c.step.id, "w1");
    advance(4000); // reading pace, then the pause after it
    assert.equal(c.step.id, "h1");
    c.setPaused(true);
    advance(60_000);
    assert.equal(c.step.id, "h1", "paused: nothing moves");
    c.setPaused(false);
    advance(10_000);
    assert.equal(c.getState().stage, "end");
  } finally {
    mock.timers.reset();
  }
});

test("a multi-page site: the run is saved, and resume picks it up on the step's page", () => {
  localStorage.clear();
  sessionStorage.clear();
  let page = { pathname: "/app", search: "" };
  const c1 = new TourController({ script, location: () => page, storageKey: "demo" });
  c1.start("basics", { audience: "member" });
  const saved = JSON.parse(sessionStorage.getItem("demo:run"));
  assert.equal(saved.index, 0);
  c1.destroy();
  // The page loads again (as if the browser had navigated); a new controller resumes.
  const c2 = new TourController({ script, location: () => page, storageKey: "demo" });
  assert.equal(c2.resume(), true);
  assert.equal(c2.step.id, "b1");
  c2.close();
  assert.equal(sessionStorage.getItem("demo:run"), null);
  // The visitor went somewhere else: the saved run is forgotten.
  sessionStorage.setItem("demo:run", JSON.stringify({ ...saved, index: 3 - 1 }));
  page = { pathname: "/elsewhere", search: "" };
  const c3 = new TourController({ script, location: () => page, storageKey: "demo" });
  assert.equal(c3.resume(), false);
  assert.equal(sessionStorage.getItem("demo:run"), null);
});

test("page patterns: the run fills :name segments from the page it started on", () => {
  const patterned = {
    chapters: [{ id: "record", title: "A record" }],
    steps: [
      { id: "r1", chapter: "record", page: "/projects/:id", title: "Overview", text: "The record.", hash: "x1" },
      { id: "r2", chapter: "record", page: "/projects/:id/files", title: "Files", text: "Its files.", hash: "x2" },
      { id: "r3", chapter: "record", page: "/reports/:year", title: "Reports", text: "No year known.", hash: "x3" },
    ],
  };
  const { c, navigated, steps } = make({ script: patterned }, "/projects/42");
  const warn = mock.method(console, "warn", () => {});
  c.start("record");
  assert.deepEqual(navigated, [], "already on a page the pattern matches");
  c.next();
  assert.deepEqual(navigated, ["/projects/42/files"]);
  c.next();
  assert.equal(c.step.id, "r3", "no value for :year: the step runs where the visitor is");
  assert.deepEqual(navigated, ["/projects/42/files"]);
  assert.equal(warn.mock.callCount(), 1);
  assert.deepEqual(steps, ["r1", "r2", "r3"]);
  warn.mock.restore();
  c.close();
});

test("a script with no steps is refused", () => {
  assert.throws(() => new TourController({ script: { chapters: [], steps: [] } }));
});
