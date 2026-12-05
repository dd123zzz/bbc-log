# Handoff

## Decisions
- 2026-12-04: All planning decisions are recorded in PLAN.md "Decisions".
- 2026-12-04: Build with Sonnet sub-agents, with independent Opus reviews. Haiku isn't available. Check in with the user at every stage.
- 2026-12-04: **Never deploy without the user; test locally only.** The CI workflow has no deploy job until the user approves one.
- 2026-12-04: Demo mode mirrors real Firestore semantics: undefined, NaN, and non-plain objects are rejected; type mismatches overwrite; empty-map merge replaces.
- 2026-12-04: Visual direction is "Solid Glass" (docs/DESIGN.md): Apple's floating capsule shapes, fully opaque.

## Progress
| Date | Stage | Done | Next |
|---|---|---|---|
| 2026-12-04 | Planning | PLAN.md, AGENTS.md, DESIGN.md | Stage 0 scaffold |
| 2026-12-04 | Stage 0 | Scaffold, batched-write contract (`applyOps` + memory repo), Solid Glass shell. The Opus review found 2 HIGH issues (undefined values, throwing subscriber) and 8 MED/LOW issues; all were fixed with tests. 58 tests pass; lint, typecheck, format, and both builds pass. Checked in the browser in light and dark. The PWA plugin is deferred to Stage 7. | User check-in, then Stage 1 |
