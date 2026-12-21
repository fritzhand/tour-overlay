/* tour-overlay voice: speaks each line of a built script into <out>/<id>.mp3 and records
   each take in the voice manifest (the hash of the words and voice it was made from, and
   its length). Only lines with no take, or whose words or voice changed, are spoken again.

   The speaking is done by a command you choose, so any text-to-speech engine works. The
   command gets these placeholders, each already shell-quoted:
     {text_file}  a file holding the words to speak (UTF-8)
     {out}        the audio file to write (WAV, AIFF or anything ffmpeg reads)
     {voice}      script.voice.voice
     {speed}      script.voice.speed
   Words never go on the command line, so a quote or a dollar sign in a line is harmless.

   Built in: --engine say (macOS's `say`, for drafts) and --engine kokoro (Kokoro-82M, an
   open-weights voice, through cli/kokoro_tts.py; see the README). ffmpeg encodes
   every take to mono MP3 and ffprobe measures it. */
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const q = (s) => `'${String(s).replace(/'/g, `'\\''`)}'`;

export const ENGINES = {
  say: "say -v {voice} -r $(awk 'BEGIN{print int(185*{speed})}') -o {out}.aiff -f {text_file} && mv {out}.aiff {out}",
  kokoro: `${q(process.env.TOUR_PYTHON || "python3")} ${q(fileURLToPath(new URL("./kokoro_tts.py", import.meta.url)))} {text_file} {out} {voice} {speed}`,
};

/** Fill a command template. Every value is shell-quoted. */
export function fillCommand(template, values) {
  return template.replace(/\{(text_file|out|voice|speed)\}/g, (_, k) => (k === "speed" ? String(Number(values[k]) || 1) : q(values[k])));
}

/** Lines that need a new take. */
export function staleSteps(script, manifest, voiceDir, { all = false, only = null } = {}) {
  return script.steps.filter((s) =>
    only ? only.has(s.id) : all || manifest.takes?.[s.id]?.hash !== s.hash || !existsSync(join(voiceDir, `${s.id}.mp3`)),
  );
}

function run(cmd, args, opts = {}) {
  const r = spawnSync(cmd, args, { encoding: "utf8", ...opts });
  if (r.error) throw new Error(`${cmd}: ${r.error.message}`);
  if (r.status !== 0) throw new Error(`${cmd} exited ${r.status}: ${(r.stderr || r.stdout || "").trim().slice(-600)}`);
  return r.stdout;
}

export function speak({ script, manifest, voiceDir, command, all, only, overwrite = false, log = console.log }) {
  manifest.takes ||= {};
  manifest.voice = script.voice;
  mkdirSync(voiceDir, { recursive: true });
  const todo = staleSteps(script, manifest, voiceDir, { all, only });
  // A file this manifest never recorded may be another tour's take in a shared folder.
  const owned = new Set(Object.keys(manifest.takes));
  const foreign = todo.filter((s) => !owned.has(s.id) && existsSync(join(voiceDir, `${s.id}.mp3`))).map((s) => `${s.id}.mp3`);
  if (foreign.length && !overwrite) {
    throw new Error(
      `${voiceDir} already holds ${foreign.join(", ")}, which this manifest did not record. ` +
        "If another tour shares the folder, give each tour its own --voice-dir; to replace the files, pass --overwrite.",
    );
  }
  const tmp = mkdtempSync(join(tmpdir(), "tour-voice-"));
  try {
    for (const s of todo) {
      const textFile = join(tmp, `${s.id}.txt`);
      const raw = join(tmp, `${s.id}.audio`);
      writeFileSync(textFile, s.say ?? s.text);
      run("sh", ["-c", fillCommand(command, { text_file: textFile, out: raw, voice: script.voice?.voice ?? "", speed: script.voice?.speed ?? 1 })]);
      if (!existsSync(raw) || statSync(raw).size < 100) throw new Error(`${s.id}: the voice command wrote no audio`);
      const mp3 = join(voiceDir, `${s.id}.mp3`);
      run("ffmpeg", ["-y", "-loglevel", "error", "-i", raw, "-ac", "1", "-ar", "24000", "-b:a", "64k", mp3]);
      const seconds = Number(run("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", mp3]).trim());
      if (!(seconds > 0.3)) throw new Error(`${s.id}: the take has no length`);
      manifest.takes[s.id] = { hash: s.hash, seconds: Math.round(seconds * 100) / 100 };
      log(`  spoke ${s.id} (${seconds.toFixed(1)} s)`);
    }
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
  // Forget takes for lines that are gone, and delete their files. Only files this manifest
  // recorded: anything else in the folder (another tour's takes) is left alone.
  const ids = new Set(script.steps.map((s) => s.id));
  for (const id of Object.keys(manifest.takes)) {
    if (ids.has(id)) continue;
    delete manifest.takes[id];
    rmSync(join(voiceDir, `${id}.mp3`), { force: true });
  }
  const sorted = Object.fromEntries(script.steps.filter((s) => manifest.takes[s.id]).map((s) => [s.id, manifest.takes[s.id]]));
  return { manifest: { voice: manifest.voice, takes: sorted }, spoken: todo.length };
}
