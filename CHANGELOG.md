# Changelog

## Unreleased

- A step's `page` can have `:name` segments (`/projects/:id`). The run fills them in from
  the pages it has already been on; with no value, the step runs where the visitor is.
- `voice` deletes only the takes its manifest recorded, so several tours can share a voice
  folder. It stops rather than overwrite a file its manifest did not make (`--overwrite`
  replaces it). `check --voice` no longer reports other files in the folder.
- The launcher no longer says words appear "as they are spoken" when no step has a take.
  New string: `fineNoVoice`.
- Guides: Next.js and React, more than one language, your own voice.
- A step scrolls so the card fits under its element. An element that leaves no room is shown
  from its top, not its middle, and the ring on it stops above the card (`scrollDelta`, `fitRing`).
- An element of the fixed header itself can be ringed: `insets` no longer hides it.
- An element scrolled out of its own panel, or sideways out of a carousel, is brought into view.

## 0.1.0 (16-Dec-2026)

First release.

- `createTour`: launcher, spotlight, caption card and closing card in plain DOM, with the
  styles injected and themed through custom properties.
- `TourController`: the headless tour, for drawing your own interface.
- Chapters, audiences, the first-visit offer, `?tour` and `data-tour-open`.
- Cross-page runs: a router callback for single-page apps, a saved place for multi-page sites.
- Voice takes tied to a hash of their words and voice; reading pace when there is no take.
- CLI: `build`, `check` (drift, targets, pages, links, writing rules, takes) and `voice`
  (Kokoro, macOS `say`, or any command).
