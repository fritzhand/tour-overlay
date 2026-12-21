#!/usr/bin/env node
/* tour-overlay: build, check and voice a tour script.

     tour-overlay build <tour.source.json> [-o tour.json] [--check]
     tour-overlay check <tour.json> [--source tour.source.json] [--src <dir>]... [--pages /,/settings]
                        [--voice --manifest voice-manifest.json --voice-dir public/tour/voice] [--no-style]
     tour-overlay voice <tour.json> --manifest voice-manifest.json --voice-dir public/tour/voice
                        (--engine say|kokoro | --tts "<command>") [--all] [--only a,b] [--overwrite] [--check]
*/
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { buildScript, render } from "../cli/build.mjs";
import { checkTour, usedSpots } from "../cli/check.mjs";
import { ENGINES, speak, staleSteps } from "../cli/voice.mjs";

const [cmd, ...rest] = process.argv.slice(2);
const flags = { _: [] };
for (let i = 0; i < rest.length; i++) {
  const a = rest[i];
  if (!a.startsWith("-")) {
    flags._.push(a);
    continue;
  }
  const key = a.replace(/^-+/, "");
  const next = rest[i + 1];
  const boolean = ["check", "voice", "no-style", "all", "overwrite", "help"].includes(key);
  const value = boolean || next === undefined || next.startsWith("-") ? true : (i++, next);
  if (key === "src") (flags.src ||= []).push(value);
  else flags[key] = value;
}
const readJson = (p) => JSON.parse(readFileSync(p, "utf8"));
const die = (m) => {
  console.error(m);
  process.exitCode = 1;
};
const USAGE = readFileSync(new URL(import.meta.url), "utf8").split("*/")[0].split("\n").slice(1).join("\n").replace(/^\/\*\s?/, "");

function cmdBuild() {
  const src = flags._[0];
  if (!src) return die("usage: tour-overlay build <tour.source.json> [-o tour.json] [--check]");
  const out = resolve(flags.o || flags.out || src.replace(/\.source\.json$/, ".json").replace(/^(?!.*\.json$)(.*)$/, "$1.json"));
  if (resolve(src) === out) return die("build: the output would overwrite the source; pass -o");
  let text;
  try {
    text = render(buildScript(readJson(src)));
  } catch (e) {
    return die(e.message);
  }
  if (flags.check) {
    const current = existsSync(out) ? readFileSync(out, "utf8") : "";
    if (current !== text) return die(`build: ${out} differs from ${src}: run tour-overlay build ${src}`);
    return console.log(`build: ${out} is current`);
  }
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, text);
  const steps = JSON.parse(text).steps;
  console.log(`build: wrote ${out}, ${steps.length} steps, ${steps.reduce((n, s) => n + s.say.split(/\s+/).length, 0)} spoken words`);
}

function cmdCheck() {
  const file = flags._[0];
  if (!file) return die("usage: tour-overlay check <tour.json> [options]");
  const errors = checkTour({
    scriptText: readFileSync(file, "utf8"),
    source: flags.source ? readJson(flags.source) : undefined,
    spots: flags.src ? usedSpots(flags.src) : undefined,
    pages: typeof flags.pages === "string" ? flags.pages.split(",").map((p) => p.trim()) : undefined,
    voice: !!flags.voice,
    manifest: flags.manifest && existsSync(flags.manifest) ? readJson(flags.manifest) : { takes: {} },
    voiceDir: flags["voice-dir"],
    style: !flags["no-style"],
  });
  if (errors.length) return die(`check: ${errors.length} problem(s)\n` + errors.map((e) => `  - ${e}`).join("\n"));
  const n = JSON.parse(readFileSync(file, "utf8")).steps.length;
  console.log(`check: OK, ${n} steps${flags.src ? ", every spot set on an element" : ""}${flags.voice ? ", every step with a current take" : ""}`);
}

function cmdVoice() {
  const file = flags._[0];
  const manifestPath = flags.manifest;
  const voiceDir = flags["voice-dir"];
  if (!file || !manifestPath || !voiceDir) return die("usage: tour-overlay voice <tour.json> --manifest <file> --voice-dir <dir> (--engine say|kokoro | --tts <command>)");
  const script = readJson(file);
  const manifest = existsSync(manifestPath) ? readJson(manifestPath) : { takes: {} };
  if (flags.check) {
    const stale = staleSteps(script, manifest, voiceDir);
    if (stale.length) return die(`voice: ${stale.length} line(s) have no current take: ${stale.map((s) => s.id).join(", ")}`);
    return console.log("voice: every line has a current take");
  }
  const command = typeof flags.tts === "string" ? flags.tts : ENGINES[flags.engine];
  if (!command) return die(`voice: pass --engine (${Object.keys(ENGINES).join(", ")}) or --tts "<command with {text_file} and {out}>"`);
  try {
    const { manifest: next, spoken } = speak({
      script,
      manifest,
      voiceDir,
      command,
      all: !!flags.all,
      overwrite: !!flags.overwrite,
      only: typeof flags.only === "string" ? new Set(flags.only.split(",")) : null,
    });
    mkdirSync(dirname(resolve(manifestPath)), { recursive: true });
    writeFileSync(manifestPath, JSON.stringify(next, null, 2) + "\n");
    console.log(`voice: ${spoken} line(s) spoken; ${Object.keys(next.takes).length} of ${script.steps.length} have a take. Listen to new takes before you ship them.`);
  } catch (e) {
    die(`voice: ${e.message}`);
  }
}

if (cmd === "build") cmdBuild();
else if (cmd === "check") cmdCheck();
else if (cmd === "voice") cmdVoice();
else {
  console.log(USAGE.trim());
  if (cmd && cmd !== "help" && !flags.help) process.exitCode = 1;
}
