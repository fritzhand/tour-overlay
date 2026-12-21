# tour-overlay

[![CI](https://github.com/fritzhand/tour-overlay/actions/workflows/ci.yml/badge.svg)](https://github.com/fritzhand/tour-overlay/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](./LICENSE)

Product tours for websites and web apps: a spotlight on each part of the interface, a
caption card that says what it is for, and, if you want one, a voice that reads it aloud.
Built for onboarding: show a new user around your product once, and let them replay any
part of it later.

- **Spotlight and card.** Each step dims the page, rings one element, and places the card
  beside it without covering it. On a phone the card docks full width at the top or bottom.
- **Narration that cannot drift.** Every line's voice take is tied to a hash of its exact
  words and voice. Change a word and the old take stops playing; the step runs at reading
  pace until you record it again. A check in CI catches it first.
- **Captions always on.** The card shows the words being spoken, so the tour works with the
  sound off and for people who cannot hear it.
- **Chapters and audiences.** Split a tour into chapters, let people start from any of them,
  and show signed-out visitors and signed-in members different chapters.
- **Across pages.** A step names the page it runs on. In a single-page app the tour calls
  your router; on a multi-page site it loads the page and picks up where it was.
- **Any framework, no dependencies.** Plain DOM and TypeScript. Works in a static site,
  React, Vue, Svelte or anything else. About 11 KB gzipped, styles included.
- **Accessible.** Keyboard driven (arrows, Esc), focus trapped in the launcher and returned
  when the tour closes, the page behind the launcher made inert, reduced motion respected,
  light and dark themes.

![The launcher, a step with the spotlight, and the phone layout](docs/screenshots.png)

## Try the example

```bash
git clone https://github.com/fritzhand/tour-overlay.git
cd tour-overlay
npm install
npm run example      # http://localhost:5174
```

The example is a made-up project dashboard with two pages. The tour is offered on the
first visit, moves to the settings page on its own, and can be opened at a chapter with
`?tour=projects`.

## Use it

### 1. Mark the elements

Give each element a step will point at a `data-tour` name:

```html
<input type="search" data-tour="search" />
<section data-tour="projects">...</section>
<button data-tour-open>Take the tour</button>   <!-- opens the launcher; data-tour-open="billing" aims it -->
```

### 2. Write the script

`tour.source.json` holds the words. Keep it plain: say what the thing is and what it is
for, in two or three sentences.

```json
{
  "voice": { "engine": "kokoro", "voice": "af_heart", "speed": 1 },
  "title": "Take the tour",
  "lede": "Where your projects live, how to find one, and where your settings are.",
  "chapters": [
    { "id": "basics", "title": "The dashboard" },
    { "id": "settings", "title": "Team and billing", "audience": "member" }
  ],
  "steps": [
    { "id": "search", "chapter": "basics", "page": "/", "spot": "search",
      "title": "Find anything", "text": "Search looks through project names, tasks and comments." },
    { "id": "team", "chapter": "settings", "page": "/settings", "spot": "team",
      "title": "Your team", "text": "Invite people by email and choose what each person can change." }
  ],
  "end": { "title": "You are set", "actions": [{ "href": "/new", "label": "Start a project", "primary": true }] }
}
```

| Step field | |
|---|---|
| `id` | Lowercase, stable. It names the voice file. |
| `chapter` | A chapter id. A chapter's steps sit together, in chapter order. |
| `title`, `text` | The card's heading and words. `text` is also what is spoken. |
| `say` | Optional: what to speak instead of `text`. |
| `page` | Optional: the path (and query) the step runs on. A `:name` segment matches any one segment (`/projects/:id`); the run fills it in from the pages it has already been on. |
| `spot` | Optional: a `data-tour` name, or a list of names; the first visible one wins (`["sidebar", "menu-button"]` for a layout that folds on a phone). |
| `scene` | Optional: any JSON. Your `onStep` hook reads it to open a panel, switch a tab or select a record. |
| `link` | Optional: `{ "href", "label" }`, or the name of an entry in the top-level `links` map. Opens in a new tab. |

Top level: `voice`, `title`, `lede`, `note` (small print under the launcher), `pronounce`
(words the voice should say differently: `{ "SaaS": "sass" }`), `links`, `chapters`, `steps`, `end`.

### 3. Build and check it

```bash
npx tour-overlay build tour.source.json -o public/tour.json
npx tour-overlay check public/tour.json --source tour.source.json --src src --pages /,/settings
```

`build` adds `say` (with pronunciations applied and initials like "API" spelled out) and
`hash` to every step. `check` fails when the built file is out of date, a `spot` is not set
on any element in your source folders, a page is not one you listed, a link is not https,
or a line has an exclamation mark, a hype word or more than three sentences (`--no-style`
turns the writing rules off). Put it in CI.

### 4. Start it

```js
import { createTour } from "tour-overlay";
import script from "./tour.json";

const tour = createTour({ script });

tour.offer("basics");   // first visit: opens the launcher once, never again after it is closed or finished
```

Or with a script tag, on a site with no build step: run `npm run build` here, copy
`dist/tour-overlay.iife.js` to your site, and:

```html
<script src="/js/tour-overlay.iife.js"></script>
<script>
  fetch("/tour.json").then((r) => r.json()).then((script) => TourOverlay.createTour({ script }));
</script>
```

The package is not on npm yet; until it is, install it from GitHub
(`npm install github:fritzhand/tour-overlay`), which builds it on install.

## Add a voice

The voice is optional. Without it each step runs at reading pace. With it, each step plays
its take and moves on when the take ends.

```bash
npx tour-overlay voice public/tour.json \
  --manifest public/tour/voice-manifest.json \
  --voice-dir public/tour/voice \
  --engine kokoro
```

Only lines with no take, or whose words or voice changed, are spoken. When you remove a
line, its take is deleted; other files in the folder are left alone. Give each tour (and
each language) its own `--voice-dir`: the command stops rather than overwrite a file its
manifest did not make, unless you pass `--overwrite`. Then pass the manifest in:

```js
createTour({ script, manifest, audioBase: "/tour/voice/" });
```

Engines:

- `--engine kokoro`: [Kokoro-82M](https://huggingface.co/hexgrad/Kokoro-82M), an
  open-weights voice (Apache-2.0) that runs on a laptop. Needs Python with
  `pip install kokoro soundfile`; set `TOUR_PYTHON` to that environment's interpreter.
- `--engine say`: macOS's built-in voices, for drafts.
- `--tts "<command>"`: anything else. The command gets `{text_file}` (the words, in a
  file), `{out}` (the audio file to write), `{voice}` and `{speed}`. Words never go on the
  command line.

ffmpeg encodes every take to mono MP3. Listen to new takes before you ship them: the hash
proves the take matches the words, not that it sounds right. Add
`--voice --manifest ... --voice-dir ...` to `check` so CI fails on a missing or stale take.

Say in the launcher's `note` that the voice is synthetic.

## Options

```js
createTour({
  script,                    // the built tour.json
  manifest,                  // the voice manifest (optional)
  audioBase: "/tour/voice/", // where the takes are served
  storageKey: "tour",        // prefix for what the tour remembers in the browser
  audience: () => (user ? "member" : "visitor"),   // which chapters to offer
  navigate: (page) => router.push(page),           // single-page apps: your router
  onStep: (step) => applyScene(step.scene),        // put the app in the step's state
  onStop: () => applyScene(null),                  // and back when it stops
  onEvent: (e) => analytics.track(`tour_${e.type}`, e),
  insets: () => ({ top: 64, bottom: bottomNavHeight() }),  // keep clear of fixed bars
  theme: "auto",             // "light" | "dark"
  strings: { start: "Start", notNow: "Later" },    // every label, for translation
  urlParam: "tour",          // ?tour opens the launcher, ?tour=<chapter> aims it; false turns it off
  injectStyles: true,        // false if you import tour-overlay/tour-overlay.css yourself
});
```

The returned tour has `open(chapter?)`, `start(chapter?)`, `offer(chapter?)`, `close()`,
`next()`, `prev()`, `pause()`, `play()`, `toggleMute()`, `getState()`, `subscribe(fn)`,
`hasSeen(chapter)`, `resetSeen()`, `setAutoOffer(on)`, `refresh()` and `destroy()`.

Call `start` (or `open`, whose Start button does it) from a click: a browser only plays
sound after the person has acted on the page. When a run moves to another page with a full
page load, the browser may hold the sound back; the card then asks the person to press play.

### Theming

Every color, radius and font is a custom property on `.to-layer`:

```css
.to-layer {
  --to-accent: #0f766e;   /* the ring, focus outlines, links */
  --to-fill: #0f766e;     /* the main button */
  --to-on-fill: #fff;
  --to-font: "Inter", system-ui, sans-serif;
  --to-radius: 12px;
}
```

### React

The overlay draws itself, so React only needs to create it once, destroy it on the way
out, and call `start` from a click:

```tsx
import { useEffect, useRef } from "react";
import { createTour, type Tour } from "tour-overlay";

export function TourButton({ script, manifest }) {
  const tour = useRef<Tour | null>(null);
  useEffect(() => {
    const t = createTour({ script, manifest });
    tour.current = t;
    return () => {
      t.destroy();
      tour.current = null;
    };
  }, [script, manifest]);
  return <button type="button" onClick={() => tour.current?.start()}>Take the tour</button>;
}
```

Mark elements with `data-tour="..."` as in plain HTML. With a router, pass
`navigate: (page) => router.push(page)`. [Next.js and React](docs/nextjs.md) has the full
version: the App Router, colors that follow your app's theme, and checking it in CI.

### Your own interface

`TourController` is the tour without any drawing: stages, steps, voice, storage and pages.
Subscribe to it and render your own card; `placeCard` and `findTarget` are exported for that.

```js
import { TourController, placeCard, findTarget } from "tour-overlay";
```

## Guides

- [Next.js and React](docs/nextjs.md): installing, a tour button, pages with an id in
  them, brand colors in light and dark.
- [A tour in more than one language](docs/languages.md): files, voices and a full set of
  Spanish strings.
- [Your own voice](docs/custom-voices.md): a `--tts` script for a hosted text-to-speech
  API, and what is easy to miss.

## Writing a good tour

- One idea per step, two or three sentences, in plain words. Say what the thing is and what
  it is for; skip what the person can see for themselves.
- Point at something on every step you can. A card with nothing to point at is a slide.
- Keep chapters short (under a minute) and let people start from any of them.
- Offer the tour once. Do not reopen it on every visit; put a "Take the tour" button where
  people can find it again.
- Only describe what is live. A tour that shows a feature that is not there loses trust in
  the rest.

## Develop

```bash
npm install
npm test            # builds, then runs the unit tests (core, controller, CLI)
npm run example     # the example at http://localhost:5174
```

See [AGENTS.md](./AGENTS.md) for how the code is laid out and the rules for changing it.

## License

MIT
