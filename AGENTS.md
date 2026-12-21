# AGENTS.md

How this repo is laid out and the rules for changing it. Read it before you edit anything.
CLAUDE.md points here.

## What it is

A library for narrated, captioned product tours: a spotlight on one element at a time, a
caption card beside it, an optional voice, and a CLI that keeps the script, the voice takes
and the app in step. No runtime dependencies. MIT.

## Layout

| Path | What it holds |
|---|---|
| `src/core.ts` | Pure functions: the script's types, takes and hashes, timing, which steps a run plays, page matching, card placement. No DOM, no timers. |
| `src/player.ts` | `StepPlayer`: plays one step's take, or runs a reading-pace clock when there is none, then a short pause. `Clock` is a pausable timer. |
| `src/controller.ts` | `TourController`: the headless state machine (closed, launch, run, end), seen and muted storage, the first-visit offer, cross-page runs, events. |
| `src/overlay.ts` | `TourOverlay`: the DOM. Launcher and closing card (modal), spotlight and caption card (not modal), keyboard, focus, follow loop. |
| `src/index.ts` | `createTour`: wires the two, injects the styles, handles `?tour`, `data-tour-open` and resuming a run. The public API. |
| `src/tour-overlay.css` | Every style. Theme tokens are custom properties on `.to-layer`. `src/styles.ts` is generated from it by the build; never edit that. |
| `cli/` | `build.mjs` (source to script), `check.mjs` (the validator), `voice.mjs` (takes through any TTS command), `kokoro_tts.py`. |
| `bin/tour-overlay.mjs` | The CLI entry: `build`, `check`, `voice`. |
| `docs/` | Guides: Next.js and React, more than one language, your own voice. |
| `examples/basic/` | A made-up two-page dashboard and its tour. `npm run example`. |
| `test/` | `node --test` suites against `dist/` and `cli/`. |
| `scripts/` | `build.mjs` (tsc, esbuild, styles), `serve.mjs` (the example server). |

## Rules

1. **Pure stays pure.** Anything that can be a function of its inputs goes in `core.ts` (or
   `cli/build.mjs`, `cli/check.mjs`) and gets a test. The DOM lives only in `overlay.ts`.
2. **The first take starts inside a click.** `start`, `next`, `prev` and play call
   `player.unlock()`; never start a run from a timer or a load event and expect sound. Code
   that starts a run without a click must handle `blocked`.
3. **A take plays only when its hash matches.** Never loosen `takeOf`. A changed word must
   silence the old take.
4. **Captions are always on.** The card shows the step's words whether or not a voice plays.
5. **Storage can fail.** Every localStorage and sessionStorage access goes through the
   wrappers in `controller.ts`; the tour must run in a private window.
6. **No dependencies at runtime.** Dev dependencies are TypeScript and esbuild only.
7. **Accessibility is not optional.** Keep: Esc closes, arrows step, Tab is trapped in the
   launcher and the page behind it is inert, focus returns to what opened the tour, the
   spotlight takes no pointer events, reduced motion turns off movement, controls have labels.
8. **No product or company names** in the library, the example or the docs, other than the
   example's fictional "Acme Board". Example data stays invented.
9. Strings a person reads go through `TourStrings`, so they can be translated.

## Before you call a change done

```bash
npm test               # builds, then every suite; must be all green
npm run typecheck
npm run example        # and look at it: open the launcher, run a chapter, cross to settings, try a phone width
```

A change to the overlay's look is checked by looking at it in a browser, wide and at phone
width, in light and dark. Tests do not see layout.
