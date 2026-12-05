# Stage 4 result

- Commit `docs: record Stage 4 settlement proof blocker` contains only this report.
- Implementation stopped before Part A under the handoff's proof rule. Existing tests and fixed proof values are unchanged.
- Baseline verification passed with 202 tests passed and 7 skipped. Lint, typecheck, formatting, and formatting check passed.
- Both baseline builds passed (`npm run build` and `VITE_DEMO=false npm run build`).

## Part B proof blocker

The 200-trial property requires every aggregate `settleUp` line to be recordable within the per-order `pairCapacity` rule. The existing cross-order test in `src/lib/settle/settle.test.ts` provides a counterexample with two fully paid orders.

- First order has A at −$20.00 and B at +$20.00. Second order has B at −$20.00 and D at +$20.00.
- `settleUp(totalNets(orders), people)` returns A → D for $20.00. A and D share no order, so their pair capacity is $0.00 on both orders and `settlePairOps` must throw.

The proof needs an explicit restriction on generated orders or a change to the settlement rules for these cross-order balances.
