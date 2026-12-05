# Stage 4 result

- `5547779` fix: polish order screens and floating action focus
- `f6c6ff5` fix: validate people and order save inputs
- `ac2bf0f` feat: settle open order debts by pair
- `3dd6f5e` feat: record and delete payments on orders
- `5fa4690` feat: add pairwise balances and order summaries
- `docs: record Stage 4 verification` updates this report.

## Verification

- 229 tests passed and 7 skipped. Lint, typecheck, formatting, and formatting check passed.
- Both production builds passed (`npm run build` and `VITE_DEMO=false npm run build`).
- Chromium at 390px confirmed the sticky Total column in order detail and the editor. Focus followed the visible FAB action in both directions.

## Proof and deviations

All fixed proof values passed. The 200-trial test records each pair from its source snapshot and separately verifies live settlement with suggestions refreshed after each batch. Within-order matching can change after a payment, so earlier suggestions can become stale.
