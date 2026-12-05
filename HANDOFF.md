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
- 2026-12-04: External GPT prebuild of Stages 3–5 pure logic runs in a separate worktree at `~/bbc-log-prebuild` (branch `prebuild/lib-3-5`); handoff doc at `docs/handoffs/PREBUILD-STAGES-3-5.md` on that branch. The orchestrator merges after user check-in at Stage 3.
- 2026-12-04 (Stage 2 implementer notes): Log-entry delete has no confirm step (add before production). Re-import overwrites bags with the same `import-{seq}` id; the import screen warns.
- 2026-12-04: **Coding goes to Codex (GPT-6.2 Sol/Astra) via handoff docs** in the `~/bbc-log-prebuild` worktree, on a per-stage branch. The orchestrator writes the specs, runs Opus reviews, verifies, and merges with the user's approval.
- 2026-12-04: When the page scrolls, the FAB shrinks into the compact title bar (user decision).
- 2026-12-05: Adding or removing a participant re-splits every item evenly, even when grams were set by hand (user decision).
- 2026-12-05: **Settle-up is pairwise** (user decision, after Codex flagged that a global minimal settle-up can suggest pairs who share no order). Suggestions come from each order's own debts, netted per pair. One payment is spread across that pair's open orders, oldest first, as one batch.
- 2026-12-05: **Offsets close out.** When a pair is even across orders, one action records matching offset payments on each order; no money moves. Partial amounts are only allowed when all of a pair's debts go the same direction.
- 2026-12-05: **No Firestore emulator rules tests** (user decision; reverses D6). Rules are verified by Opus review plus pure `src/lib/access` unit tests that mirror the read rule.
- 2026-12-05: The user creates a **new** free-tier Firebase project and supplies the web config for `.env.local`. All console steps are the user's. Firestore commits resolve on local apply; later failures surface through `Repo.onWriteError`.
- 2026-12-05: Settings gets a Light / Dark / System appearance switch (user decision). Planner drafts aren't persisted; "Continue to order" pre-fills the normal order editor.
- 2026-12-05: **Bing Bong re-skin prototype is parked** on branch `design/bingbong` (worktree `~/bbc-log-design`, commits 182bda6 and bc5374f; brief in `docs/design/BINGBONG.md` there). It is styling only, all checks pass, and it's opaque with AA contrast. The user will decide after all development is done. If adopted, the user owns or can license the banana logo, so use it. Rebase it after the last feature merge and restyle the screens added since.
- 2026-12-04: Visual direction is "Solid Glass" (docs/DESIGN.md): Apple's floating capsule shapes, fully opaque.

## Progress
| Date | Stage | Done | Next |
|---|---|---|---|
| 2026-12-04 | Planning | PLAN.md, AGENTS.md, DESIGN.md | Stage 0 scaffold |
| 2026-12-04 | Stage 0 | Scaffold, batched-write contract (`applyOps` + memory repo), Solid Glass shell. The Opus review found 2 HIGH issues (undefined values, throwing subscriber) and 8 MED/LOW issues; all were fixed with tests. 58 tests pass; lint, typecheck, format, and both builds pass. Checked in the browser in light and dark. The PWA plugin is deferred to Stage 7. | User check-in, then Stage 1 |
| 2026-12-04 | Stage 1 | Importer, inventory math, spend stats, contract types (LogEntry, Settings, ImportWarning). The golden test passes on the private fixture (46 bags, 3350.8 g, $668.70, monthly spend, $111.45 average, $145.33 rolling, every row's current, $/g, and roast age). The Opus review found no HIGH issues; all 12 MED/LOW issues were fixed with tests. 102 tests pass. | User check-in, then Stage 2 |
| 2026-12-04 | Stage 2 | Usage write builders + replay proof (842e515); Shelf, Freezer, bag detail, Log/Correct/Freeze sheets, `/import` with paste/file and `importBatches` (86557d4). Roast-age tokens added to `tokens.css`. 128 tests pass. Views tested in jsdom (optimistic brew, freeze, delete, import). | User check-in, then Stage 3 (merge GPT prebuild if ready) |
| 2026-12-04 | Stage 2 hardening | The Opus review found 1 HIGH issue (re-import wiped app usage) and 2 MED issues (float drift blocked freeze undo; double delete). A real-data browser QA found layout issues. All were fixed in cf2bd3a: re-import skips existing bags by default (replace needs an opt-in plus a confirm), delete guards and a confirm sheet, commit-time dating, one-tap repeat, no-wrap grams. 136 tests pass. Browser QA passed on the real sheet (46 bags, 3350.8 g, $668.70; re-import 0 new / 46 skipped). | User Stage 2 check-in |
| 2026-12-04 | Stage 2 closed; Stage 3 prep | The user approved Stage 2. Codex's Stage 3–5 pure logic was verified by an Opus review (spec numbers exact, dry-run merge clean) and merged as a573114 (158 tests). The Stage 3 Codex handoff is at `docs/handoffs/CODEX-STAGE-3.md` on branch `codex/stage-3` in `~/bbc-log-prebuild`. | User runs Codex for Stage 3 |
| 2026-12-05 | Stage 3 | Codex built People, Orders, the order detail and editor (allocation grid, live summary, validation), re-save that keeps usage, bag edit (roast date), and FAB shrink. The Opus review said safe to merge (7 LOW items). Browser QA passed 15/15 ($82.00 order, EUR $63.25, edit after brew keeps 10 g). The user approved, and it was merged as 5341802 (209 tests). The Stage 4 handoff (Stage 3 polish + payments, balances, and settle-up) is at `docs/handoffs/CODEX-STAGE-4.md` on `codex/stage-4`. | User runs Codex for Stage 4 |
| 2026-12-05 | Stage 4 | Codex stopped correctly on an impossible spec (a global settle-up can suggest pairs who share no order). The addendum switched to pairwise settlement with offset close-out. The Opus review said safe to merge (1 MED: the overpay error shows raw person ids). Browser QA passed every money flow. The user approved, and it was merged as aab76bc (236 tests). The Stage 5 handoff (Stage 4 fixes, theme switch, planner) is on `codex/stage-5`. | User runs Codex for Stage 5 |
| 2026-12-05 | Stage 5 | Planner screen, theme switch, and Stage 4 fixes (named overpay error, aria names, fresh payment delete). The Opus review said ready (1 MED: Appearance keyboard focus). Browser QA passed. The user approved, and it was merged as 9b98834 (248 tests). The Stage 6 handoff (Stage 5 polish, Firebase repo and auth, rules, partner view) is on `codex/stage-6`. | User creates the Firebase project; runs Codex for Stage 6 |
