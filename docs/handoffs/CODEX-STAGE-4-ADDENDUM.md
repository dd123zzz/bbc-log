# Addendum to CODEX-STAGE-4.md: pairwise settlement (supersedes parts of Part B)

You stopped correctly. The property test in `CODEX-STAGE-4.md` could not hold: `settleUp` across all orders can suggest "A pays D" when A and D share no order, and payments may only be recorded inside an order (a user decision). The user has decided on these rules:

1. **Suggest only pairwise settlements.** Each suggested line is between two people who share at least one order, built from each order's own debts. This sometimes gives more lines than the global minimum, but every line can be recorded.
2. **Offsets close out.** If A owes B on one order and B owes A the same amount on another, the pair shows as **even**. One action records matching offset payments on both orders, so no money moves.

Everything in `CODEX-STAGE-4.md` still applies (Part A polish, screens, ground rules, paths) **except the items replaced below**. Where they conflict, this addendum wins. You may keep or replace your blocker RESULT commit; the final RESULT file must describe the finished work.

## Replaced: Part B logic (`src/lib/settle`)

Keep these unchanged, with their existing tests: `orderNets`, `totalNets`, `settleUp`, `recordPaymentOps`. `totalNets` is still what the "You're owed / You owe" summary uses.

Add:

- `export type Transfer`, `export type Balance` (export the existing ones).
- `deletePaymentOps(order, payment, currentPayments)`, exactly as in the original spec.
- `orderPairDebts(order): Transfer[]` = `settleUp(orderNets(order), order.participants)`. These are the order's own debts; it's deterministic.
- `pairCapacity(order, from, to): Cents` is the `amountCents` of the `orderPairDebts(order)` line from `from` to `to`, or 0 if there isn't one. **This replaces the old min-of-nets definition.**
- `pairBalances(orders, peopleOrder: string[]): PairBalance[]`

  ```ts
  export interface PairBalance {
    from: string;            // who pays, after netting; when amountCents is 0, the earlier of the two in peopleOrder
    to: string;
    amountCents: Cents;      // >= 0; 0 means "even" but with open order debts to close out
    orders: { orderId: string; from: string; to: string; amountCents: Cents }[]; // every open order debt between the two, oldest first (date, then id)
  }
  ```

  - It covers every unordered pair with at least one open order debt.
  - Each pair is netted across its orders.
  - Sort by `amountCents` descending, then by the position of `from` and then `to` in `peopleOrder` (people not listed go last).
- `settlePairOps(orders, input: { a: string; b: string; at: DateKey; newId: () => string; amountCents?: Cents }): WriteOp[]`
  - It returns **one batch** with one op per touched order (through `recordPaymentOps`'s validation).
  - **Without `amountCents` (settle in full):** for every open order debt between `a` and `b`, record a payment from that order's debtor to its creditor for the full amount. This includes offsets in both directions.
  - **With `amountCents` (partial):** this is only allowed when every open order debt between the two goes the **same direction**. Spread the payment across orders oldest first, `min(remaining, debt)` per order, from debtor to creditor.
  - Throw `RangeError` in these cases:
    - The pair has no open debts.
    - The amount isn't positive whole cents.
    - The amount is more than the total, with the message giving the maximum (e.g. "C can pay A at most $20.00 across open orders").
    - Debts go both directions and an amount was given, with the message "Debts go both ways between these two; settle in full".

**Proof:** `src/lib/settle/settlePair.test.ts`. These numbers are fixed.

- **O1, O2, O3** are as in the original spec:
  - O1 (2026-11-01): $100, 100 g, 25 g each for A, B, C, D, with A→seller 6000 and B→seller 4000.
  - O2 (2026-11-10) and O3 (2026-11-20): $20, 20 g, 10 g each for A and C, with A→seller 2000.
- `orderPairDebts(O1)` = **C→A 2500, D→B 1500, D→A 1000**.
- `pairCapacity(O1,'C','A')` = **2500**, `pairCapacity(O1,'D','A')` = **1000**, `pairCapacity(O2,'C','A')` = **1000**, and `pairCapacity(O1,'A','C')` = **0**.
- `pairBalances([O1,O2,O3], ['A','B','C','D'])` = **C→A 4500 (3 orders: O1 2500, O2 1000, O3 1000), D→B 1500, D→A 1000**, in that order.
- `settlePairOps([O3,O1,O2], { a:'C', b:'A' })` gives **3 ops: O1 2500, O2 1000, O3 1000**. After applying them, `totalNets` gives **C 0**, and `orderNets(O2)` and `orderNets(O3)` are all 0.
- `settlePairOps([O2,O3], { a:'C', b:'A', amountCents: 1500 })` gives **O2 1000, O3 500**. With `amountCents: 2500` it throws, and the message contains **"$20.00"**.
- **Chain (the blocker case):**
  - O4 (2026-11-05): $40, 20 g, 10 g each for A and B, with B→seller 4000, so A −2000 and B +2000.
  - O5 (2026-11-06): $40, 20 g, 10 g each for B and D, with D→seller 4000, so B −2000 and D +2000.
  - `pairBalances([O4,O5], ['A','B','D'])` = **A→B 2000, B→D 2000**, with **no A–D line**.
  - Each line settles in **1 op**.
- **Offset:**
  - O6 (2026-11-07): $20, 20 g, 10 g each for A and B, with B→seller 2000, so A owes B 1000.
  - O7 (2026-11-08): the same, with A→seller 2000, so B owes A 1000.
  - `pairBalances([O6,O7], ['A','B'])` = **one line, from A to B, amountCents 0, 2 orders**.
  - `settlePairOps([O6,O7], { a:'A', b:'B' })` gives **2 ops: O6 A→B 1000, O7 B→A 1000**, after which both orders net to 0.
  - With `amountCents: 500` it throws "Debts go both ways between these two; settle in full".
- **Property test:** with a seeded generator, 200 random sets of 1 to 4 orders with random participants and payers. For every line from `pairBalances`, apply `settlePairOps` in full. Afterward, **every order's `orderNets` is all 0**, and `pairBalances` is empty.

## Replaced: Balances screen behavior

The rest of the Balances screen (summary card, per-person nets, layout) stays as in the original spec.

- The settle-up list comes from `pairBalances(orders, peopleOrder)` (Settings people, with self first). Use "Me" for the self person.
  - Lines with an amount read **"C pays Me $25.00 · 1 order"** and have a **Record** button.
  - Lines at 0 read **"Me and B are even · 2 orders to close"** and have a **Close out** button.
- **Record sheet:**
  - The amount is pre-filled with the full amount, labeled "Up to $X across N orders".
  - The amount can only be edited when all of the pair's debts go the same direction. Otherwise it's fixed, with the note "Settles in full (debts go both ways)".
  - Saving commits **one** `settlePairOps` batch.
- **Close out:** opens a confirm sheet ("Record offsetting payments on 2 orders? No money changes hands.") and then commits **one** `settlePairOps` batch with no amount.

**Proof (jsdom tests against the memory repo).** People are Me (=A), B, C, D. These numbers are fixed.

- **O1 only:**
  - The summary reads **"You're owed $35.00"**.
  - The lines are **"C pays Me $25.00 · 1 order"**, **"D pays B $15.00 · 1 order"**, and **"D pays Me $10.00 · 1 order"**.
  - Recording the first line is **one commit with 1 op**, after which the summary reads **"You're owed $10.00"** and C reads **"settled"**.
- **O2 and O3:**
  - The line reads "C pays Me $20.00 · 2 orders". Recording it is **one commit with 2 ops**.
  - Entering $25.00 shows an inline error containing "$20.00", and nothing is committed.
- **O6 and O7:**
  - The line reads **"Me and B are even · 2 orders to close"**.
  - Close out, then confirm, is **one commit with 2 ops**. Afterward the line is gone.
- **O4 and O5:** there's no line between Me and D.

## Resume point

Start from **Part A item 1** of `CODEX-STAGE-4.md`. Then build this addendum's logic, then the screens, as in the original work order.
