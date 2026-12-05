# Stage 3–5 prebuild result

- `db1ac28` chore(prebuild): verify baseline checks (empty commit)
- `c3f1125` feat(splits): define order types and largest-remainder allocation
- `bb45886` feat(splits): calculate order shares and batch bag writes
- `3e52d21` feat(settle): compute balances and record settlement payments
- `2195b08` feat(planner): calculate bag counts and convert plans to orders
- docs(prebuild): record stages 3–5 results (this commit)

Baseline collected 120 tests, with 113 passing and 7 private golden cases skipped.
Final collected 142 tests, with 135 passing and the same 7 skipped.
Tests, lint, typecheck, format, and format check passed before each commit.

No handoff proof values were changed. The handoff resolves older figures in PLAN.md
for Coffee Y, the saved bags, and Coffee Q's next-lowest grams.

Draft costs remain unassigned where there are no holders to split them by weight.
Planner conversion uses the draft headcount for quantities and the supplied participants for allocations.
