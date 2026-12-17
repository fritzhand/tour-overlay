# CLAUDE.md

The instructions for working in this repo live in **[AGENTS.md](./AGENTS.md)**. Read it in full
before you touch any file.

Short version, so nothing gets missed if only this file loads:

- `src/core.ts` is pure and tested; the DOM lives only in `src/overlay.ts`.
- A take plays only when its hash matches the step's words and voice. Never loosen that.
- The first narration take starts inside a click. Captions are always on.
- No runtime dependencies. No real product or company names; the example's data is invented.
- Done means `npm test` and `npm run typecheck` are green and you have looked at the example
  in a browser, wide and at phone width.
