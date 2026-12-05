# Stage 3 result

- `b647a68` feat: promote order contracts and add settings self ID
- `a34e374` fix: preserve bag usage and validate order writes
- `7c51f00` feat: add people and bag metadata write builders
- `7911e1d` feat: add people settings screen
- `fefadb1` feat: add orders list and detail screens
- `5ee86bc` feat: add the order editor and allocation grid
- `f7a9cfa` feat: edit bag details and link to their orders
- `e57b8df` feat: move floating actions into compact titles
- docs: record Stage 3 verification (this commit)

- Tests passed: 202. The 7 private golden tests skipped because the fixture is absent.
- Lint, typecheck, format, and format check passed before each commit.
- Builds passed with both `npm run build` and `VITE_DEMO=false npm run build`.
- Existing split test calls supply the new required `existingBags` argument. All original assertions and fixed proof numbers are preserved.
- Opening the editor on a fresh account initializes Me in a separate settings batch. Saving the order still uses one batch.
- Settings and bag metadata unit tests live under `src/lib/orders/`, within the edit allowlist.
- No discrepancies found in the Stage 3 proof numbers.
