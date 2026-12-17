# Contributing

Contributions are welcome. Read [AGENTS.md](./AGENTS.md) first for the architecture and
design rules.

## Setup

```bash
npm install
npm run typecheck
npm test
npm run example
```

## Guidelines

- Keep `src/core.ts` pure and unit-tested. Keep DOM logic in `src/overlay.ts`.
- Keep zero runtime dependencies.
- Maintain keyboard navigation, focus management, reduced-motion support, and always-on captions.
- Keep examples and docs completely generic (only the fictional "Acme Board" example).
- Run `npm run typecheck` and `npm test` before opening a pull request.
