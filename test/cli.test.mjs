import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, readFileSync, mkdirSync, existsSync, symlinkSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { buildScript, render, spoken, hashOf } from "../cli/build.mjs";
import { checkTour, usedSpots } from "../cli/check.mjs";
import { fillCommand, speak, staleSteps } from "../cli/voice.mjs";

const source = {
  voice: { engine: "test", voice: "v1", speed: 1 },
  pronounce: { Acme: "Ack me" },
  links: { docs: { href: "https://example.com/docs", label: "Read the docs" } },
  chapters: [
    { id: "start", title: "Start" },
    { id: "more", title: "More" },
  ],
  steps: [
    { id: "s1", chapter: "start", page: "/", spot: "hero", title: "Welcome to Acme", text: "Acme keeps your API keys & notes in one place." },
    { id: "s2", chapter: "more", spot: ["search", "menu"], title: "Search", text: "Find anything.", link: "docs" },
  ],
};

test("spoken words: pronunciations, initials spelled out, & as and", () => {
  assert.equal(spoken("Acme keeps your API keys & notes.", { Acme: "Ack me" }), "Ack me keeps your A P I keys and notes.");
});

test("build adds say and hash, resolves links, and refuses a bad source", () => {
  const out = buildScript(source);
  assert.equal(out.steps[0].say, "Ack me keeps your A P I keys and notes in one place.");
  assert.equal(out.steps[0].hash, hashOf(source.voice, out.steps[0].say));
  assert.deepEqual(out.steps[1].link, source.links.docs);
  assert.throws(() => buildScript({ ...source, steps: [{ ...source.steps[0], colour: "red" }] }), /unknown key/);
  assert.throws(() => buildScript({ ...source, steps: [source.steps[1], source.steps[0]] }), /out of chapter order/);
  assert.throws(() => buildScript({ ...source, steps: [{ ...source.steps[0], chapter: "x" }] }), /unknown chapter/);
  assert.throws(() => buildScript({ ...source, steps: [source.steps[0], { ...source.steps[0] }] }), /duplicate/);
  // A different voice changes every hash, so every line is spoken again.
  const other = buildScript({ ...source, voice: { ...source.voice, voice: "v2" } });
  assert.notEqual(other.steps[0].hash, out.steps[0].hash);
});

test("check: drift, missing spots, writing rules, links and takes", () => {
  const text = render(buildScript(source));
  assert.deepEqual(checkTour({ scriptText: text, source, spots: new Set(["hero", "search", "menu"]) }), []);
  assert.match(checkTour({ scriptText: text.replace("Find anything.", "Find it."), source })[0], /differs from its source/);
  const missing = checkTour({ scriptText: text, spots: new Set(["search"]) });
  assert.ok(missing.some((e) => /spot "hero"/.test(e)));
  const loud = render(buildScript({ ...source, steps: [{ ...source.steps[0], text: "This is amazing! One. Two. Three. Four." }, source.steps[1]] }));
  const style = checkTour({ scriptText: loud });
  assert.ok(style.some((e) => /exclamation/.test(e)));
  assert.ok(style.some((e) => /hype word/.test(e)));
  assert.ok(style.some((e) => /three sentences/.test(e)));
  assert.deepEqual(checkTour({ scriptText: loud, style: false }), []);
  const badLink = render(buildScript({ ...source, links: { docs: { href: "http://example.com", label: "x" } } }));
  assert.ok(checkTour({ scriptText: badLink }).some((e) => /https/.test(e)));
  const takes = checkTour({ scriptText: text, voice: true, manifest: { takes: { s1: { hash: "old", seconds: 2 }, gone: { hash: "x", seconds: 1 } } } });
  assert.ok(takes.some((e) => /s1: its take was made from other words/.test(e)));
  assert.ok(takes.some((e) => /s2: no take/.test(e)));
  assert.ok(takes.some((e) => /gone: a take for a line that is gone/.test(e)));
});

test("usedSpots finds data-tour values in HTML, JSX and scripts", () => {
  const dir = mkdtempSync(join(tmpdir(), "tour-spots-"));
  writeFileSync(join(dir, "a.html"), `<nav data-tour="nav"></nav><input data-tour='search'>`);
  writeFileSync(join(dir, "b.tsx"), `<div data-tour={"hero"} /> el.dataset.tour = "late"; x.setAttribute("data-tour", "attr")`);
  mkdirSync(join(dir, "node_modules"));
  writeFileSync(join(dir, "node_modules", "c.js"), `data-tour="ignored"`);
  symlinkSync(join(dir, "does-not-exist.html"), join(dir, "broken.html"));
  assert.deepEqual([...usedSpots([dir])].sort(), ["attr", "hero", "late", "nav", "search"]);
});

test("voice: commands are shell-quoted, and only stale lines are spoken", () => {
  assert.equal(fillCommand("tts -f {text_file} -o {out} -s {speed}", { text_file: "/tmp/it's.txt", out: "/tmp/o.wav", speed: "1.1" }), `tts -f '/tmp/it'\\''s.txt' -o '/tmp/o.wav' -s 1.1`);
  const script = buildScript(source);
  const dir = mkdtempSync(join(tmpdir(), "tour-voice-"));
  writeFileSync(join(dir, "s1.mp3"), "x");
  const manifest = { takes: { s1: { hash: script.steps[0].hash, seconds: 2 } } };
  assert.deepEqual(staleSteps(script, manifest, dir).map((s) => s.id), ["s2"]);
  assert.deepEqual(staleSteps(script, manifest, dir, { all: true }).map((s) => s.id), ["s1", "s2"]);
});

const hasFfmpeg = spawnSync("ffmpeg", ["-version"]).status === 0;
test("voice end to end with a stand-in engine (needs ffmpeg)", { skip: !hasFfmpeg && "ffmpeg not installed" }, () => {
  const script = buildScript(source);
  const dir = mkdtempSync(join(tmpdir(), "tour-voice-e2e-"));
  // The stand-in engine writes a second of silence per line.
  const command = "ffmpeg -loglevel error -f lavfi -i anullsrc=r=24000:cl=mono -t 1.2 -f wav {out}";
  const { manifest, spoken } = speak({ script, manifest: { takes: {} }, voiceDir: dir, command, log: () => {} });
  assert.equal(spoken, 2);
  assert.ok(existsSync(join(dir, "s1.mp3")));
  assert.ok(manifest.takes.s1.seconds > 1);
  assert.deepEqual(checkTour({ scriptText: render(script), voice: true, manifest, voiceDir: dir }), []);
  const again = speak({ script, manifest, voiceDir: dir, command, log: () => {} });
  assert.equal(again.spoken, 0, "nothing is stale");
});

test("voice: two tours can share a folder; each deletes only its own takes (needs ffmpeg)", { skip: !hasFfmpeg && "ffmpeg not installed" }, () => {
  const command = "ffmpeg -loglevel error -f lavfi -i anullsrc=r=24000:cl=mono -t 1.2 -f wav {out}";
  const dir = mkdtempSync(join(tmpdir(), "tour-voice-shared-"));
  const a = buildScript(source);
  const b = buildScript({ ...source, steps: [{ ...source.steps[0], id: "b1" }, { ...source.steps[1], id: "b2" }] });
  const ma = speak({ script: a, manifest: { takes: {} }, voiceDir: dir, command, log: () => {} }).manifest;
  const mb = speak({ script: b, manifest: { takes: {} }, voiceDir: dir, command, log: () => {} }).manifest;
  assert.deepEqual(readdirSync(dir).sort(), ["b1.mp3", "b2.mp3", "s1.mp3", "s2.mp3"], "voicing tour b kept tour a's takes");
  // Tour a drops a line: its file goes, tour b's stay.
  const a2 = buildScript({ ...source, steps: [source.steps[0]], chapters: [source.chapters[0]] });
  speak({ script: a2, manifest: ma, voiceDir: dir, command, log: () => {} });
  assert.deepEqual(readdirSync(dir).sort(), ["b1.mp3", "b2.mp3", "s1.mp3"]);
  assert.deepEqual(checkTour({ scriptText: render(b), voice: true, manifest: mb, voiceDir: dir }), [], "another tour's files are not this tour's problem");
  // A third tour whose ids clash with files it does not own is stopped, not let to overwrite them.
  assert.throws(() => speak({ script: b, manifest: { takes: {} }, voiceDir: dir, command, log: () => {} }), /did not record.*--overwrite/);
  assert.equal(speak({ script: b, manifest: { takes: {} }, voiceDir: dir, command, overwrite: true, log: () => {} }).spoken, 2);
});

test("the CLI builds and checks the example", () => {
  const r = spawnSync("npm", ["run", "-s", "example:build"], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr + r.stdout);
  assert.match(r.stdout, /check: OK/);
  const built = JSON.parse(readFileSync("examples/basic/tour.json", "utf8"));
  assert.ok(built.steps.every((s) => s.hash && s.say));
});
