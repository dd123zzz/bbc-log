# Handoff: pure logic for Stages 3–5 (splits, settle-up, order planner)

You are an external builder (a ChatGPT model) working **in parallel** with another team that is building UI in a different checkout. Follow this document exactly. Everything you need is here.

## Where you work (isolation rules)

- **Your checkout:** `/Users/danieldai/bbc-log-prebuild`, a git worktree on branch **`prebuild/lib-3-5`**.
- **Never** touch `/Users/danieldai/bbc-log` (the main checkout). Another agent is committing there.
- **Never** switch branches, rebase, merge, `git push`, or deploy anything. The orchestrator merges your branch after verifying it.
- **Paths you may create or edit (only these):**
  - `src/lib/orders/**` (types for this work)
  - `src/lib/splits/**`
  - `src/lib/settle/**`
  - `src/lib/planner/**`
- **Read-only for you:**
  - `src/types.ts`, `src/data/repo.ts` (the `WriteOp` type)
  - `src/lib/writes/ops.ts`, `src/lib/writes/apply.ts`, `src/lib/writes/paths.ts`
  - `src/lib/dates`, `src/lib/format`, `src/lib/inventory`
  - `AGENTS.md`, `PLAN.md`
- Do **not** edit `src/types.ts`. Put new types in `src/lib/orders/types.ts`; the orchestrator will promote them at merge.
- Commit only your paths: `git add src/lib/orders src/lib/splits src/lib/settle src/lib/planner && git commit -m "..."`. Use Conventional Commits (`feat(splits): ...`, `test(settle): ...`), one logical change per commit.

## Setup

```sh
cd /Users/danieldai/bbc-log-prebuild
npm ci                                  # needs network
npm test                                # 120 tests should already pass
```

Before **every** commit, all of these must pass:
- `npm test`, `npm run lint`, `npm run typecheck`
- `npm run format` then `npm run format:check`

You don't need to run the builds. A golden test reads a private, gitignored file that you won't have; it **skips** itself, and that is expected.

## Ground rules (from AGENTS.md)

- Everything you write is **pure TypeScript**: no React, no DOM, no Firebase, no `Date.now()`. Dates are passed in as `YYYY-MM-DD` strings.
- **Money is integer cents.** Grams are numbers rounded to 0.1. Never compare floats without rounding first.
- **Writes are batches:** builders return `WriteOp[]` (from `src/data/repo.ts`). They never perform I/O. `applyOps` in `src/lib/writes/apply.ts` mirrors Firestore and **rejects `undefined`, NaN, and non-plain objects**, so omit optional keys instead of setting them to `undefined`.
- Imports use explicit `.ts` extensions (e.g. `import { x } from '../dates/index.ts'`). `tsconfig` requires this.
- Match the existing style: look at `src/lib/inventory/index.ts` and `src/lib/writes/usage.ts`.

## Rounding rule (used everywhere below)

Use **largest remainder**:
1. Compute each exact share.
2. Floor every share to the unit (1 cent for money, 0.1 g for grams).
3. Hand out the leftover units one at a time to the largest remainders. Ties go in **participant order**.
4. The shares must add up to the total **exactly**.

Put this in one tested helper: `src/lib/splits/largestRemainder.ts`.

## Types (`src/lib/orders/types.ts`)

```ts
import type { Cents, DateKey, Grams } from '../../types.ts';

export interface OrderItem {
  id: string;
  roaster: string;
  name: string;
  bagGrams: Grams;     // grams per bag
  qty: number;         // bags bought
  unitPrice: number;   // price per bag in the ORDER currency, as a decimal (e.g. 26 for €26.00)
}
export interface OrderExtra { id: string; label: string; amountCents: Cents } // already in USD cents
export interface Payment {
  id: string;
  from: string;              // personId
  to: 'seller' | string;     // 'seller' or a personId
  amountCents: Cents;
  at: DateKey;
}
export interface Order {
  id: string;
  ownerUid: string;
  viewerEmails: string[];
  title: string;
  date: DateKey;
  currency: string;          // 'USD', 'EUR', ...
  fxRate: number;            // USD per 1 unit of currency; 1 for USD
  tariffPct: number;         // e.g. 15 for 15%; 0 if none
  items: OrderItem[];
  extras: OrderExtra[];
  participants: string[];    // personIds, in display order
  alloc: Record<string, Record<string, Grams>>; // itemId -> personId -> grams
  payments: Payment[];
  v: 1;
}
```

## Stage 3: `src/lib/splits`

**Pricing per item, rounded per step:**
- `coffeeCents = round(unitPrice * qty * fxRate * 100)`
- `tariffCents = round(coffeeCents * tariffPct / 100)`
- `totalCents = coffeeCents + tariffCents`

**Functions:**
- `itemCost(order, item)` returns `{ coffeeCents, tariffCents, totalCents }`.
- `equalAlloc(item, people: string[])` returns `Record<personId, Grams>`. It splits `bagGrams * qty` among `people` with the 0.1 g largest-remainder rule.
- `overrideAlloc(item, people, current, personId, grams)` fixes one person's grams and re-splits the rest equally among the others (largest remainder). It throws `SplitError` if grams < 0 or more than the item holds.
- `validateOrder(order)` throws `SplitError` if:
  - any item's allocated grams add up to more than `bagGrams * qty`,
  - any person in `alloc` isn't in `participants`,
  - or any amount is negative or non-finite.
- `personShares(order)` returns, per participant: `{ grams, coffeeCents, extrasCents, totalCents, items: Record<itemId, { grams, cents }> }`.
  - Each item's `totalCents` is split among its holders **by grams** (largest remainder).
  - The sum of all `extras` is split among participants **by each person's total grams** across all items (largest remainder).
- `myBags(order, meId, opts: { newBagId: (itemId: string) => string })` returns `Bag[]` (the `Bag` type is in `src/types.ts`), one per item where `meId` holds grams > 0:
  - `grams` is my grams; `consumedG: 0`; `portions: {}`; `archived: false`; `note: ''`.
  - `roastDate: null`; `purchased` is the order date's month; `distributor` is the order title.
  - `orderRef: { orderId, itemId }`.
  - `costCents` is my item cents **plus my extras spread across my bags by grams** (largest remainder), so my bags add up exactly to my `totalCents`.
- `saveOrderOps(uid, order, meId, opts)` returns **one batch**:
  - a `set` of the order at `orders/{order.id}`,
  - plus a `set` (merge: true) of each of my bags at `users/{uid}/bags/{bagId}` (use `bagPath` from `src/lib/writes/paths.ts`).
  - It calls `validateOrder` first.

**Proof:** `src/lib/splits/splits.test.ts` uses invented people A–D. These numbers are fixed; do not change them. If your code disagrees, the code is wrong.

- **Order 1 (USD, fxRate 1, tariff 0), participants A, B, C, D:**
  - Coffee X: 100 g, $40, held by A, B, C, D, gives **25 g / $10.00** each.
  - Coffee Y: 200 g, $30, held by A, B, C, gives **66.7 / 66.7 / 66.6 g**. Cost follows grams (10.005 / 10.005 / 9.99, then largest remainder with ties to A), giving **A $10.01, B $10.00, C $9.99**.
  - Extra "shipping" $12.00, split by total grams (A 91.7, B 91.7, C 91.6, D 25), gives **A $3.67, B $3.67, C $3.66, D $1.00**, adding up to exactly $12.00.
  - Totals: A **$23.68**, B **$23.67**, C **$23.65**, D **$11.00**, adding up to exactly **$82.00**.
- **Order 2 (EUR, fxRate 1.10, tariff 15):** one item, qty 1, €50, gives coffee **5500**, tariff **825**, total **6325** cents.
- **A second currency check:** €26 at 1.08305 with 15% gives **2816 / 422 / 3238**; €38 gives **4116 / 617 / 4733**.
- **Override:** in a 100 g item split among A, B, C, `overrideAlloc(..., 'B', 50)` gives **A 25, B 50, C 25**. Costs and extras follow the grams.
- **Rejections:**
  - Allocating more grams than the item holds throws `SplitError`.
  - A person missing from `participants` throws `SplitError`.
- **`saveOrderOps` for Order 1 with me = A:**
  - It returns exactly **3 ops**: the order and 2 bags.
  - The bags are **25 g at 1100 cents** (1000 coffee + 100 extras) and **66.7 g at 1268 cents** (1001 coffee + 267 extras). Together they add up to A's **2368**.
  - Applying the ops with `applyOps(new Map(), ops, '2026-12-04T12:00:00Z')` succeeds.
- **Property test:** with a seeded random generator (write a tiny LCG; no new dependencies), 200 random orders. In every one, personShares' total cents equal the sum of item totals plus extras, and every item's grams equal its allocation.

## Stage 4: `src/lib/settle`

- `orderNets(order)` returns `Record<personId, Cents>`, net = paid − owed:
  - Owed is `personShares(order)[p].totalCents`.
  - A payment `{from: X, to: 'seller'}` adds to X.
  - A payment `{from: X, to: Y}` adds to X and subtracts from Y (X paid Y back).
- `totalNets(orders)` adds up `orderNets` across orders. People who appear only in some orders count as 0 elsewhere.
- `settleUp(nets, order: string[])` returns `{ from, to, amountCents }[]`, built greedily:
  - Repeatedly match the **largest debtor** with the **largest creditor**, transferring the smaller of the two amounts.
  - Break ties by position in `order`.
  - Skip zero amounts.
- `recordPaymentOps(order, payment)` returns **one batch**: an `update` to `orders/{id}` that adds the payment to `payments` with `arrayUnion` (from `src/lib/writes/ops.ts`).

**Proof:** `src/lib/settle/settle.test.ts`. These numbers are fixed.

- **Two payers:** one $100 USD item, held 25 g each by A, B, C, D ($25 each). A paid the seller 6000 and B paid 4000.
  - Nets: **A +3500, B +1500, C −2500, D −2500**, adding up to **0**.
  - `settleUp(nets, ['A','B','C','D'])`, compared as a **set**, is: **C→A 2500, D→B 1500, D→A 1000**.
- Adding the payment `{from:'C', to:'A', amountCents:2500}` leaves **A +1000, B +1500, C 0, D −2500**.
- **Across orders:** B is +2000 on one order and −2000 on another, so `totalNets` gives B **0** and `settleUp` produces no line involving B.
- **Property test:** 200 seeded random orders with random payments. Nets always add up to 0, and applying every `settleUp` transfer as a payment brings every net to 0.

## Stage 5: `src/lib/planner`

**Input per coffee:** `{ id, roaster, name, bagGrams, bagPriceCents, desiredPerPersonG }`, plus `people: number`.

Per coffee:
- `bags = desired === 0 ? 0 : ceil(desired * people / bagGrams)`
- `totalCents = bags * bagPriceCents`
- `perPersonCents = round(totalCents / people)`
- `actualPerPersonG = round1(bags * bagGrams / people)`
- `nextLowestG = bags > 0 ? round1((bags - 1) * bagGrams / people) : null`

**Totals:** sum of `desiredPerPersonG`, sum of `totalCents`, and `round(sum / people)`.

`planToOrder(plan, opts: { id, title, date, ownerUid, participants: string[], newItemId })` returns an `Order` in USD (fxRate 1, tariff 0):
- one item per coffee with bags > 0 (`qty = bags`, `unitPrice = bagPriceCents / 100`),
- `alloc` set by `equalAlloc`,
- no payments and no extras.

**Proof:** `src/lib/planner/planner.test.ts` uses 5 people. These numbers are fixed.

- **P** (125 g bag, 4000 cents, 50 g each): **2 bags**, **8000** total, **1600** per person, next lowest **25**.
- **Q** (250 g, 3000 cents, 50 g each): **1 bag**, **600** per person, next lowest **0**.
- **R** (0 g each): **0 bags**, 0 total, next lowest **null**.
- **Totals:** **100 g** per person, **11000** total, **2200** per person.
- `planToOrder` then `personShares`: every participant gets **50 g of P** and **50 g of Q**, at **$16.00 + $6.00**.

## When you're done

Write `docs/handoffs/PREBUILD-STAGES-3-5.RESULT.md` in your checkout (this path is also yours). Commit it, keeping it under 25 lines:
- the commits you made,
- the test count (it was 120),
- every place you deviated from this document, and why,
- anything you think the spec got wrong. **Report it; don't "fix" the expected numbers.**

The orchestrator will then:
1. re-run every check,
2. get an independent review from a different model,
3. merge `prebuild/lib-3-5` into `master` at the Stage 3 check-in with the user, moving the `Order` types into `src/types.ts`.
