# Handoff

## Decisions
- 2026-12-04: All planning decisions are recorded in PLAN.md "Decisions".
- 2026-12-04: Build with Sonnet sub-agents, with independent Opus reviews. Haiku isn't available. Check in with the user at every stage.
- 2026-12-04: **Never deploy without the user; test locally only.** The CI workflow has no deploy job until the user approves one.
- 2026-12-04: Demo mode mirrors real Firestore semantics: undefined, NaN, and non-plain objects are rejected; type mismatches overwrite; empty-map merge replaces.
- 2026-12-04: The golden fixture is converted from the user's DD-Inventory.html into `tests/fixtures/private/dd-inventory.csv` (gitignored).
- 2026-12-04: Import year inference walks backward by seq from asOf. The days-of-roast cross-check uses the sheet's own date (auto-detected), not today. Roast age is shown only while shelf grams remain.
- 2026-12-04 (Stage 2):
  - Finished bags go in a collapsed "Finished" section at the bottom of the Shelf.
  - Shelf rows show roaster + name, grams left with a fill bar, and a roast-age chip (resting 0–7 days, peak 8–45, past peak 46+).
  - Import also accepts paste from Google Sheets (tab-separated).
- 2026-12-04: Visual direction is "Solid Glass" (docs/DESIGN.md): Apple's floating capsule shapes, fully opaque.

## Progress
| Date | Stage | Done | Next |
|---|---|---|---|
| 2026-12-04 | Planning | PLAN.md, AGENTS.md, DESIGN.md | Stage 0 scaffold |
| 2026-12-04 | Stage 0 | Scaffold, batched-write contract (`applyOps` + memory repo), Solid Glass shell. The Opus review found 2 HIGH issues (undefined values, throwing subscriber) and 8 MED/LOW issues; all were fixed with tests. 58 tests pass; lint, typecheck, format, and both builds pass. Checked in the browser in light and dark. The PWA plugin is deferred to Stage 7. | User check-in, then Stage 1 |
| 2026-12-04 | Stage 1 | Importer, inventory math, spend stats, contract types (LogEntry, Settings, ImportWarning). The golden test passes on the private fixture (46 bags, 3350.8 g, $668.70, monthly spend, $111.45 average, $145.33 rolling, every row's current, $/g, and roast age). The Opus review found no HIGH issues; all 12 MED/LOW issues were fixed with tests. 102 tests pass. | User check-in, then Stage 2 |
