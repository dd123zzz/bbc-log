# Handoff: Stage 3 polish + Stage 4 (payments, balances, settle-up)

You are an external builder (Codex). This document is your complete spec. The orchestrator verifies and merges your branch; the user checks in at the end of the stage.

## Where you work

- **Checkout:** `/Users/danieldai/bbc-log-prebuild`, branch **`codex/stage-4`** (from master `5341802`, which already includes your Stage 3).
- **Never** touch `/Users/danieldai/bbc-log`. **Never** switch branches, rebase, merge, push, or deploy.
- **Paths you may edit:**
  - `src/lib/settle/**`, `src/lib/splits/**`, `src/lib/writes/settings.ts`
  - `src/hooks/**`
  - `src/views/**`
  - `src/components/LargeTitle.*`, `src/components/Fab.*`, `src/components/index.ts`
  - `src/App.tsx` (routes only)
  - `docs/handoffs/CODEX-STAGE-4.RESULT.md`
- **Read-only:**
  - `src/types.ts` (no changes are needed this stage)
  - `src/data/**`, `src/lib/writes/apply.ts`, `src/lib/writes/ops.ts`, `src/styles/**`
  - all other `src/lib/**`
  - `AGENTS.md`, `PLAN.md` (Stage 4), `docs/DESIGN.md`. Read all of these first.
- Commit with Conventional Commits, one logical change per commit, adding only your paths.

Before **every** commit, all of these must pass:
- `npm test`, `npm run lint`, `npm run typecheck`
- `npm run format`, then `npm run format:check`

Before your **final** commit, also run `npm run build` and `VITE_DEMO=false npm run build`.

Same ground rules as Stage 3:
- one batch per user action, from a pure builder,
- pure `src/lib`,
- integer cents,
- no `undefined` in ops,
- Solid Glass: no translucency and no `backdrop-filter`,
- labels on every control, color always paired with text, reduced motion respected,
- commit-time dating (see `makeUsageCtx` in `src/hooks/useUsage.ts`).

## Part A: Stage 3 polish (from the independent review)

1. **Order editor exchange rate:** when the currency is not USD, the exchange rate starts **empty and is required**. Switching away from USD clears it, and switching back to USD sets it to 1. Validation shows "Enter the exchange rate (USD per 1 EUR)" and Save stays disabled until a rate is entered.
2. **FAB focus:**
   - The hidden twin (big FAB or compact title-bar button) must use the `inert` attribute plus `aria-hidden`, not `disabled`.
   - If the focused twin is about to be hidden, move focus to the visible twin.
   - Add a test for this.
3. **Resilient screens:** wrap the share and net calculations in `OrdersView` and `OrderView` so a malformed order renders a row that says "Couldn't calculate this order" instead of crashing the screen. Test it with a corrupted order document in the memory repo.
4. **Emails:** `savePeopleOps` trims and lowercases emails, and order `viewerEmails` are lowercased and de-duplicated.
5. **`savePeopleOps`:** throw if `selfId` isn't one of the people.
6. **Duplicate bags:** `saveOrderOps` throws `SplitError` if `existingBags` contains two bags for the same `orderRef.itemId`.
7. **Wide tables:** in `OrderSharesTable` and the editor's live summary, the **Total** column is sticky on the right with a solid `--surface-1` background and a 1px `--hairline` left border. That way it's always visible on a 390px screen, and the rest scrolls behind it.

Participant changes keep re-splitting every item evenly. **That is the user's decision; don't change it.**

## Part B: Stage 4 logic (`src/lib/settle`)

Keep `orderNets`, `totalNets`, `settleUp`, and `recordPaymentOps` working as they do now. Their existing tests must stay unchanged. Add the following:

- `export type Transfer` and `export type Balance`. They're already defined in the file; just export them.
- `deletePaymentOps(order, payment, currentPayments: Payment[]): WriteOp[]` returns **one** `update` on `orders/{id}` with `payments: arrayRemove(payment)`. It throws `RangeError('payment already deleted')` if no payment with that id is in `currentPayments`.
- `pairCapacity(order, from, to): Cents` returns `max(0, min(-net[from], net[to]))` using `orderNets(order)`. This is how much `from` can pay `to` on that order.
- `settlePairOps(orders: Order[], input: { from, to, amountCents, at: DateKey, newId: () => string }): WriteOp[]`
  - It returns **one batch** that spreads a person-to-person payment across the orders where `pairCapacity > 0`.
  - Orders are taken **oldest first** (by `date`, then `id`), each getting `min(remaining, capacity)`. Each order receives one payment `{ id: newId(), from, to, amountCents, at }` through the same validation as `recordPaymentOps`, so there's one op per touched order.
  - It throws `RangeError` if the amount isn't positive whole cents, if `from === to`, or if the amount is more than the total capacity across all orders. The message includes the maximum, e.g. "C can pay A at most $20.00 across open orders".

**Proof:** `src/lib/settle/settlePair.test.ts`. These numbers are fixed; do not change them.

- **O1** (date 2026-11-01): one USD item, $100, 100 g, held 25 g each by A, B, C, D. Payments: A→seller 6000 and B→seller 4000.
- **O2** (2026-11-10) and **O3** (2026-11-20): each is one USD item, $20, 20 g, held 10 g each by A and C, with A→seller 2000. So on each, **A is +1000 and C is −1000**.
- Checks:
  - `pairCapacity(O1,'C','A')` = **2500**, `pairCapacity(O2,'C','A')` = **1000**, and `pairCapacity(O1,'A','C')` = **0**.
  - `settlePairOps([O3, O1, O2], { from:'C', to:'A', amountCents: 4500, ... })` returns **3 ops**, in order **O1 2500, O2 1000, O3 1000**. After applying them, `totalNets` gives **C 0**, and every order still nets to 0.
  - `settlePairOps([O2, O3], { from:'C', to:'A', amountCents: 1500 })` gives **O2 1000, O3 500** (2 ops).
  - `settlePairOps([O2, O3], { from:'C', to:'A', amountCents: 2500 })` throws, and the message contains **"$20.00"**.
  - `deletePaymentOps` with a stale list throws; with a current list it gives 1 op with `arrayRemove`.
- **Property test:** with a seeded generator, 200 random sets of 1 to 4 orders. Applying every `settleUp(totalNets(orders), participants)` line through `settlePairOps` succeeds, and the resulting `totalNets` are all 0.

## Part B: Stage 4 screens

1. **Order detail (`/orders/:id`):** replace the "Payments: coming in Stage 4" note with a **Payments** section:
   - **Payment list:** each payment shows from → to (the seller shows as "Seller"), the amount, and the date.
   - **Delete:** each payment has a Delete button with a confirm sheet ("Delete this $X payment?"), committing `deletePaymentOps`. It's disabled while its commit is pending.
   - **Record payment:** a "Record payment" button opens a Sheet with From (a participant), To ("Seller" or a participant), Amount ($), and Date (default today). Saving commits `recordPaymentOps`. Errors show inline; the Save button is disabled while pending and the error clears when inputs change.
   - **Per-order balance:** a table of each person and their net, for example "+$10.00 owed" in `--positive` or "−$25.00 owes" in `--negative`. Text always comes with the color, and zero reads "settled".
2. **Balances (`/balances`):** a link to it sits at the **top of the Orders tab** as a summary Card: "You're owed $X" / "You owe $Y" / "All settled", from `totalNets` for `selfId`.
   - **Per-person nets** across all orders, with the same text and color treatment.
   - **Settle-up list:** `settleUp(totalNets(orders), peopleOrder)`, where `peopleOrder` is Settings people order with self first. Each line reads "C pays Me $25.00" and has a **Record** button.
   - **Record sheet:** pre-filled with from, to, and amount. The amount is editable, and it shows "Up to $X across N orders" from the summed `pairCapacity`. Saving commits **one** `settlePairOps` batch.
3. **Orders list:** each row also shows my net on that order ("You're owed $X" / "You owe $Y" / "Settled").

**Proof (jsdom tests against the memory repo).** People are Me (=A), B, C, D. Seed O1 with both seller payments as in the logic proof (writing the order doc directly into the memory repo is fine).

- **Balances:**
  - Me (A) is **"You're owed $35.00"**.
  - The settle-up lines are **"C pays Me $25.00"**, **"D pays B $15.00"**, and **"D pays Me $10.00"**.
  - Recording the first line calls `repo.commit` **once** with **1 op**.
  - Afterward, the Balances summary reads **"You're owed $10.00"** and C reads **"settled"**.
- **Seed O2 and O3** (A and C as above, with no O1):
  - Recording C → Me for $20.00 from Balances is **one commit with 2 ops**.
  - Entering $25.00 shows an inline error containing "$20.00", and nothing is committed.
- **Order detail:** recording a seller payment updates the per-order balance table, and deleting it (after confirming) restores the previous nets.
- **Polish:**
  - The exchange-rate test: switching to EUR without a rate keeps Save disabled.
  - The FAB focus test.
  - The corrupted-order test.
  - The email lowercase test.
  - The duplicate-bag `SplitError` test.

## When done

Write and commit `docs/handoffs/CODEX-STAGE-4.RESULT.md`, keeping it under 25 lines:
- your commits,
- the test count (it was 202 in your checkout, plus 7 skipped),
- the build results,
- any deviations and why,
- anything in this spec you think is wrong. **Report it; don't change the fixed numbers.**
