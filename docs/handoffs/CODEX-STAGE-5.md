# Handoff: Stage 4 fixes + theme switch + Stage 5 (order planner)

You are an external builder (Codex). This document is your complete spec. The orchestrator verifies and merges your branch; the user checks in at the end of the stage.

## Where you work

- **Checkout:** `/Users/danieldai/bbc-log-prebuild`, branch **`codex/stage-5`** (from master `aab76bc`, which includes your Stage 4).
- **Never** touch `/Users/danieldai/bbc-log` or `/Users/danieldai/bbc-log-design`. **Never** switch branches, rebase, merge, push, or deploy.
- **Paths you may edit:**
  - `src/lib/settle/**`, `src/lib/planner/**`
  - `src/lib/writes/settings.ts`
  - `src/hooks/**`
  - `src/views/**`
  - `src/components/**`. You may **add** `src/components/ThemeSync.tsx`, but don't change existing component CSS beyond what Part A needs.
  - `src/App.tsx` and `src/main.tsx` (routes and mounting `ThemeSync` only)
  - `docs/handoffs/CODEX-STAGE-5.RESULT.md`
- **Read-only:**
  - `src/types.ts` (`Settings.theme` and `ThemePref` already exist)
  - `src/data/**`, `src/lib/writes/apply.ts`, `src/lib/writes/ops.ts`, `src/styles/**`
  - all other `src/lib/**`
  - `AGENTS.md`, `PLAN.md` (Stage 5), `docs/DESIGN.md`. Read all of these first.
- Commit with Conventional Commits, one logical change per commit, adding only your paths.
- Run `npm test`, `npm run lint`, `npm run typecheck`, `npm run format` and `npm run format:check` before **every** commit. Run `npm run build` and `VITE_DEMO=false npm run build` before your **final** commit.
- **If you run low on time or context:** commit the completed green step, then stop and report the next step. Never leave uncommitted work.
- **If a fixed number below is impossible:** stop and explain it in the RESULT file, as you did in Stage 4. Don't edit the number.

Same ground rules as before:
- one batch per user action, from a pure builder
- pure `src/lib`
- integer cents
- no `undefined` in ops
- no translucency or `backdrop-filter`
- labels on every control, color always paired with text, reduced motion respected

## Part A: Stage 4 fixes (from independent review + browser QA)

1. **Overpay error shows names (bug).** Today the over-amount error in the Balances record sheet shows raw person ids ("debdd07c-… can pay 3454f14f-… at most $20.00").
   - Fix: give `settlePairOps` an optional `nameOf?: (id: string) => string` input (default: identity) and use it in every message. The view passes the People display names, with "Me" for self.
   - Also check the amount against the line's maximum in the view before building ops, and show the same named message.
   - Tests:
     - A jsdom test with real-looking random ids (e.g. `crypto.randomUUID()`-style strings) asserts the inline error reads **"C can pay Me at most $20.00 across open orders"** and doesn't contain the ids.
     - A unit test covers `nameOf`.
2. **Accessible names.** Every per-row action button includes context in its accessible name:
   - Payment rows: `aria-label="Delete payment C to Me $25.00"`.
   - Balances: `"Record C pays Me $25.00"` and `"Close out Me and B"`.
   - Add tests that query by these names.
3. **Fresh payment on delete.** `OrderPayments` resolves the payment by id from the **current** `order.payments` when deleting, not from the copy captured when the sheet opened. If it's gone, show "This payment was already deleted" and commit nothing. Add a test.
4. **Sticky Total test.** Add a jsdom test asserting that the Total header and cells in `OrderSharesTable` carry the sticky class. Don't test computed layout.

## Part B: Light / Dark / System switch (user decision)

- `src/lib/writes/settings.ts`: `saveThemeOps(uid, theme: ThemePref): WriteOp[]` returns **one** `set` (merge: true) on `users/{uid}` with `{ theme, v: 1 }`. It rejects any other value. Add a unit test.
- `ThemeSync` component, mounted once inside the providers:
  - reads the settings doc,
  - sets `document.documentElement.dataset.theme` to `'light'` or `'dark'`,
  - removes the attribute for `'system'`,
  - and updates both `<meta name="theme-color">` tags to the current `--bg`.

  `tokens.css` already handles `:root[data-theme=dark|light]`.
- Settings screen: an **Appearance** row with a `SegmentedControl` (System / Light / Dark). Changing it commits `saveThemeOps` once.
- Tests:
  - Choosing Dark sets `data-theme="dark"` on `<html>`.
  - Choosing System removes it.
  - Each change is exactly one commit with one op.

## Part C: Stage 5 order planner

The logic already exists in `src/lib/planner` (`planCoffee`, `planTotals`, `planToOrder`), with its tests. Keep its behavior and tests unchanged.

**Screen `/orders/plan`** (a secondary "Plan an order" button on the Orders tab, next to the summary card):
- **Participants:** a multi-select from People. Me is always included. The headcount is `participants.length`, displayed as "5 people".
- **Coffees:** one row per coffee with roaster, name, bag grams, bag price ($), and desired grams per person. Add and remove rows freely.
- **Per coffee**, live from `planCoffee`:
  - **Bags:** "2 bags"
  - **Total:** "$80.00"
  - **Per person:** "$16.00 each"
  - **Actual:** "50 g each"
  - **Next lowest:** "Drop to 25 g each to buy 1 fewer bag". Show "—" when `nextLowestG` is null, and when it's 0 show "Can't buy fewer".
  - Invalid inputs show the planner's error inline for that row.
- **Totals card** from `planTotals`: "100 g each · $110.00 total · $22.00 each".
- **"Continue to order":**
  - Builds an `Order` with `planToOrder` (id from `crypto.randomUUID`-style `newId`, title "Planned order {date}", date today, ownerUid, and participants).
  - Navigates to the **existing order editor** pre-filled with that order (pass it through router state; the editor must accept an initial order for `/orders/new`).
  - The user can adjust anything and saves through the normal `saveOrderOps` path.
  - Nothing is written until Save.
- The planner draft isn't persisted. Leaving the page discards it; add a "Discard plan?" confirm if any row has input.

**Proof (jsdom tests against the memory repo).** People are Me, B, C, D, E (5 people). These numbers are fixed:
- **Coffee P** (125 g bag, $40.00, 50 g each): "2 bags", "$80.00", "$16.00 each", "50 g each", and "Drop to 25 g each to buy 1 fewer bag".
- **Coffee Q** (250 g bag, $30.00, 50 g each): "1 bag", "$30.00", "$6.00 each", "50 g each", and "Can't buy fewer".
- **Coffee R** (200 g bag, $25.00, 0 g each): "0 bags", "$0.00", and "—".
- **Totals:** "100 g each · $110.00 total · $22.00 each".
- **Continue to order:** the editor opens pre-filled with 2 items (P qty 2, Q qty 1) and 5 participants, and live summary totals show **$22.00 each and $110.00 total**.
- **Saving** is **one commit with 3 ops**: the order plus my 2 bags.
- **Your bags:** the Shelf shows my bags of **50 g at $16.00 ($0.320/g)** and **50 g at $6.00 ($0.120/g)**.
- **Removing participant E** in the planner gives P "2 bags" at "$20.00 each" with "62.5 g each".

## When done

Write and commit `docs/handoffs/CODEX-STAGE-5.RESULT.md` (under 25 lines):
- your commits,
- the test count (229 in your checkout, plus 7 skipped, before you start),
- the build results,
- any deviations and why,
- anything in this spec you think is wrong.
