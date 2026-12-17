/* tour-overlay check: the gate for a tour. Run it in CI.

   It reports a problem when:
   - the built script is not exactly what `build` makes from the source (a hand edit, or a
     source change that was not rebuilt), or a hash is wrong;
   - a step's spot names a data-tour value that no file in the source folders sets;
   - a step's page is not one of the pages you list with --pages (when you list them);
   - a link is not a clean https address (or a site-relative path);
   - a line breaks the writing rules: an exclamation mark, a hype word, or more than three
     sentences (turn these off with --no-style);
   - with --voice: a step has no current take (none, made from other words or another
     voice, or a missing or empty file), or a take or file is left over from a line that
     is gone. */
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { buildScript, hashOf, render, DEFAULT_VOICE } from "./build.mjs";

const HYPE =
  /\b(amazing|awesome|incredible|revolutionary|supercharg\w*|unlock\w*|world-class|game-chang\w*|seamless\w*|effortless\w*|magic\w*|ultimate|best-in-class|cutting-edge|blazing\w*)\b/i;
const SOURCE_EXT = /\.(html?|jsx?|tsx?|mjs|cjs|vue|svelte|astro|php|erb|hbs|njk|liquid|md|mdx)$/;
const SKIP_DIRS = new Set(["node_modules", ".git", "dist", "build", ".next", ".svelte-kit", "coverage", ".turbo", "out"]);

/** Every data-tour value set anywhere under the folders: data-tour="x", data-tour={'x'}, dataset.tour = "x", setAttribute("data-tour", "x"). */
export function usedSpots(dirs) {
  const used = new Set();
  const patterns = [
    /data-tour\s*=\s*\{?\s*["'`]([^"'`]+)["'`]/g,
    /dataset\.tour\s*=\s*["'`]([^"'`]+)["'`]/g,
    /setAttribute\(\s*["']data-tour["']\s*,\s*["'`]([^"'`]+)["'`]/g,
    /["']data-tour["']\s*:\s*["'`]([^"'`]+)["'`]/g,
  ];
  const walk = (p) => {
    let st;
    try {
      st = statSync(p);
    } catch {
      return;
    }
    if (st.isDirectory()) {
      for (const name of readdirSync(p)) if (!SKIP_DIRS.has(name)) walk(join(p, name));
    } else if (SOURCE_EXT.test(p)) {
      const text = readFileSync(p, "utf8");
      for (const re of patterns) for (const m of text.matchAll(re)) used.add(m[1]);
    }
  };
  for (const d of dirs) if (existsSync(d)) walk(d);
  return used;
}

/**
 * Checks a tour. Everything comes in as data, so the tests can feed it broken input.
 * @param {object} input
 * @param {object} [input.source]       the parsed source file
 * @param {string} input.scriptText     the built script file's text
 * @param {Set<string>} [input.spots]   data-tour values present in the app (omit to skip)
 * @param {string[]} [input.pages]      pages the tour may show (omit to skip)
 * @param {object} [input.manifest]     the voice manifest (with input.voice)
 * @param {string} [input.voiceDir]     where the takes live (with input.voice)
 * @param {boolean} [input.voice]       check the takes
 * @param {boolean} [input.style]       check the writing rules (default true)
 */
export function checkTour(input) {
  const errors = [];
  const bad = (m) => errors.push(m);
  let script;
  try {
    script = JSON.parse(input.scriptText);
  } catch (e) {
    return [`the built script is not valid JSON: ${e.message}`];
  }
  if (input.source) {
    let built;
    try {
      built = render(buildScript(input.source));
    } catch (e) {
      return [e.message];
    }
    if (built !== input.scriptText) return ["the built script differs from its source: run tour-overlay build"];
  }
  const voice = { ...DEFAULT_VOICE, ...(script.voice ?? {}) };
  const ids = new Set();
  const pages = input.pages ? new Set(input.pages) : null;
  for (const s of script.steps ?? []) {
    if (ids.has(s.id)) bad(`${s.id}: duplicate step id`);
    ids.add(s.id);
    if (s.hash && s.hash !== hashOf(voice, s.say ?? s.text)) bad(`${s.id}: its hash does not match its spoken words and voice`);
    if (input.spots && s.spot) {
      for (const name of Array.isArray(s.spot) ? s.spot : [s.spot]) {
        if (!input.spots.has(name)) bad(`${s.id}: spot "${name}" is not set on any element (no data-tour="${name}" in the source folders)`);
      }
    }
    if (pages && s.page && !pages.has(s.page.split("?")[0])) bad(`${s.id}: page ${s.page} is not one of --pages`);
    if (s.link) {
      const href = String(s.link.href ?? "");
      let ok = href.startsWith("/") && !href.startsWith("//");
      if (!ok) {
        try {
          ok = new URL(href).protocol === "https:";
        } catch {
          ok = false;
        }
      }
      if (!ok) bad(`${s.id}: the link is not an https address or a site path`);
      if (!String(s.link.label ?? "").trim()) bad(`${s.id}: the link has no label`);
    }
    if (input.style !== false) {
      for (const [k, v] of Object.entries({ title: s.title, text: s.text })) {
        if (/!/.test(v)) bad(`${s.id}: ${k} has an exclamation mark`);
        const hype = String(v).match(HYPE);
        if (hype) bad(`${s.id}: ${k} uses a hype word ("${hype[0]}")`);
      }
      if ((String(s.text).match(/[.?](\s|$)/g) ?? []).length > 3) bad(`${s.id}: more than three sentences`);
    }
  }
  if (input.voice) {
    const takes = input.manifest?.takes ?? {};
    for (const s of script.steps ?? []) {
      const t = takes[s.id];
      const file = input.voiceDir ? join(input.voiceDir, `${s.id}.mp3`) : null;
      if (!t) bad(`${s.id}: no take. Run tour-overlay voice`);
      else if (t.hash !== s.hash) bad(`${s.id}: its take was made from other words or another voice. Run tour-overlay voice`);
      else if (!(t.seconds > 0.5)) bad(`${s.id}: its take has no length`);
      else if (file && (!existsSync(file) || statSync(file).size < 1000)) bad(`${s.id}: take file ${relative(process.cwd(), file)} is missing or empty`);
    }
    for (const id of Object.keys(takes)) if (!ids.has(id)) bad(`${id}: a take for a line that is gone. Run tour-overlay voice`);
    if (input.voiceDir && existsSync(input.voiceDir)) {
      for (const f of readdirSync(input.voiceDir)) {
        if (f.endsWith(".mp3") && !ids.has(f.slice(0, -4))) bad(`${relative(process.cwd(), join(input.voiceDir, f))}: not a line of the script`);
      }
    }
  }
  return errors;
}
