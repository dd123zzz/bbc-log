# BBC Log: Agent Guidelines

Product and stages: [PLAN.md](./PLAN.md). Visual system: [docs/DESIGN.md](./docs/DESIGN.md). Progress and decisions: [HANDOFF.md](./HANDOFF.md).

## Working model
- The top-level agent is the **orchestrator**. It plans, delegates, verifies, and owns `AGENTS.md`, `PLAN.md`, `HANDOFF.md`, and `docs/`. It writes no app code.
- **Builders and fixers:** Claude Sonnet 5.5 (Haiku isn't available). **Independent reviewers:** Claude Opus 5.5, read-only, reporting findings to the orchestrator.
- Parallel workers get **disjoint path ownership** and commit only their own paths (`git add <paths>`). Nobody edits `src/types.ts` or `src/data/repo.ts` (the shared contracts) unless their prompt says so.
- The user checks in at the end of **every stage**. Don't start the next stage without them.

## Hard rules
- **Agents never deploy.** No `git push`, no `firebase deploy`, no GitHub, DNS, Firebase, or Google Cloud settings changes. The user pushes `master`, which deploys to GitHub Pages ([docs/DEPLOY.md](./docs/DEPLOY.md)), so anything merged to `master` must be ready to ship.
- Never commit `tests/fixtures/private/**`, `.env.local`, or any keys.
- Every user action is **one batch**: a pure write builder in `src/lib/writes` returns `WriteOp[]`, and `repo.commit(ops)` applies them atomically.
- `src/lib/**` is pure TypeScript (no React, no Firebase, no DOM) and fully unit-tested.
- Demo mode (`VITE_DEMO=true`) never loads Firebase code. Firebase arrives in Stage 6 behind dynamic imports.
- No `backdrop-filter` and no translucent surface backgrounds (see docs/DESIGN.md). A test enforces this.

## Build and test
| Command | Purpose |
|---|---|
| `npm run dev` | Dev server at `/bbc-log/` (use `--port 5180 --strictPort`; stop it by PID when done) |
| `npm test` | Vitest, `TZ=America/Los_Angeles` |
| `npm run lint` / `npm run typecheck` / `npm run format:check` | Static checks |
| `npm run build` and `VITE_DEMO=false npm run build` | Both must compile. Builds can hang inside the agent sandbox, so run them unsandboxed. The base defaults to `/bbc-log/`; production builds with `BASE_PATH=/`. |

`npm install` needs network access. There's no Java locally, so the Firestore rules tests run in CI only.

## Conventions
- React 19 + Vite + TypeScript, HashRouter, plain CSS with tokens from `src/styles/tokens.css`. No UI libraries.
- Money is stored in **integer cents**, and grams as numbers rounded to 0.1. Format only at the edge (`src/lib/format`).
- Dates are `YYYY-MM-DD` strings; months are `YYYY-MM`. "Today" is always passed in, never read inside `src/lib`.
- Accessibility: every control has a label, color is always paired with text, and motion respects `prefers-reduced-motion`.
- Commits: Conventional Commits (`feat:`, `fix:`, `test:`, `docs:`, `chore:`, `style:`), one logical change each.
