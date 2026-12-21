# Your own voice

`tour-overlay voice --tts "<command>"` runs any command once per line that needs a take.
A short script around a hosted text-to-speech API is enough. This is the pattern that
worked, with two voices from two different services, one per language.

## The script

The command gets four values, each already shell-quoted:

| Placeholder | What it is |
|---|---|
| `{text_file}` | A file with the words to speak, UTF-8. Words never go on the command line. |
| `{out}` | Where to write the audio. Any format ffmpeg reads; it is re-encoded to MP3. |
| `{voice}` | `voice.voice` from the source. |
| `{speed}` | `voice.speed` from the source. |

```js
#!/usr/bin/env node
// tts.mjs <text_file> <out> <voice> <speed>
import { readFileSync, writeFileSync } from "node:fs";

const [textFile, out, voice, speed = "1"] = process.argv.slice(2);
const text = readFileSync(textFile, "utf8").trim();

// One entry per voice name your sources use. Each can be a different service.
const VOICES = {
  "en-guide": { url: "https://tts.example.com/v1/speech", key: "EN_TTS_KEY", body: (t, s) => ({ voice: "guide", text: t, speed: s, format: "mp3" }) },
  "es-guide": { url: "https://speech.example.net/synthesize", key: "ES_TTS_KEY", body: (t, s) => ({ voice: "guia", input: t, speed: s, format: "mp3" }) },
};

const v = VOICES[voice];
if (!v) throw new Error(`unknown voice "${voice}": add it to VOICES`);
const key = process.env[v.key];
if (!key) throw new Error(`${v.key} is not set`);

const res = await fetch(v.url, {
  method: "POST",
  headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
  body: JSON.stringify(v.body(text, Number(speed))),
});
if (!res.ok) throw new Error(`${voice}: ${res.status} ${(await res.text()).slice(0, 300)}`);
writeFileSync(out, Buffer.from(await res.arrayBuffer()));
```

Run it with your keys loaded from a file, so they never go on the command line either:

```bash
npx tour-overlay voice tours/projects.es.json \
  --manifest tours/projects.es.voice.json --voice-dir public/tours/es/projects \
  --tts "node --env-file=.env.local scripts/tts.mjs {text_file} {out} {voice} {speed}"
```

In the source, the voice names the entry in `VOICES`:

```json
{ "voice": { "engine": "hosted", "voice": "es-guide", "speed": 1.1 }, ... }
```

## Things that are easy to miss

- **Use `{speed}`.** The CLI passes it, but nothing makes your script read it. If a voice
  comes out too slow or too fast, raise or lower `speed` in that source and check the API
  call actually sends it. Some services take a number, some a word like "fast", some
  only an instruction in the prompt.
- **Changing the voice or speed records every line again.** Both are part of each line's
  hash. That is the point (an old take never plays with new settings), but it costs a
  full run of API calls.
- **One voice folder per tour and language.** The voice command deletes the takes of
  lines its manifest recorded and you then removed. It leaves other files alone, and stops
  rather than overwrite a file its manifest did not make (`--overwrite` replaces them).
- **Listen to new takes before you ship them.** The hash proves a take was made from these
  exact words, not that the voice said them well.
- **Keep keys out of the repository.** Read them from the environment, as above.
