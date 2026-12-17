# Changelog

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
