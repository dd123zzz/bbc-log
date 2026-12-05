# Handoff: Stage 3, group orders and splits (screens and logic hardening)

You are an external builder (Codex). This document is your complete spec. The orchestrator verifies and merges your branch; the user checks in at the end of the stage.

## Where you work

- **Checkout:** `/Users/danieldai/bbc-log-prebuild`, branch **`codex/stage-3`** (branched from master `a573114`). `node_modules` is already installed; run `npm ci` only if something is missing.
- **Never** touch `/Users/danieldai/bbc-log`. **Never** switch branches, rebase, merge, `git push`, or deploy.
- **Paths you may edit for this stage:**
  - `src/types.ts`: **only** the additions listed in Part A.
  - `src/lib/orders/**`, `src/lib/splits/**`, `src/lib/settle/**`, `src/lib/planner/**`
  - `src/lib/writes/settings.ts` (new) and `src/lib/writes/usage.ts` (only the `editBag` addition)
  - `src/hooks/**`
  - `src/views/**`
  - `src/components/LargeTitle.*`, `src/components/Fab.*`, `src/components/index.ts`
  - `src/App.tsx` (routes only)
  - `docs/handoffs/CODEX-STAGE-3.RESULT.md`
- **Read-only:**
  - Contracts: `src/data/**`, `src/lib/writes/apply.ts`, `src/lib/writes/ops.ts`
  - The rest of `src/lib/**`: dates, format, import, inventory, shelf, stats
  - Styles: `src/styles/**` (tokens). Reuse the existing tokens.
  - Docs: `AGENTS.md`, `PLAN.md`, `docs/DESIGN.md`. Read all three before starting.
- Commit with Conventional Commits, one logical change per commit, adding only your paths.

Before **every** commit, all of these must pass:
- `npm test`, `npm run lint`, `npm run typecheck`
- `npm run format`, then `npm run format:check`

Before your **final** commit, also run `npm run build` and `VITE_DEMO=false npm run build`.

## Ground rules

These come from `AGENTS.md`:
- **One batch per user action:** a pure builder returns `WriteOp[]`, and the view calls `repo.commit(ops)` once. Don't put ad-hoc ops in views.
- `src/lib/**` stays pure: no React, no DOM, no `Date.now()`. "Today" and ids are passed in. Commit-time dating uses the pattern in `src/hooks/useUsage.ts` (`makeUsageCtx`).
- Money is integer cents and grams are rounded to 0.1. `applyOps` rejects `undefined`, NaN, and non-plain objects, so omit optional keys instead of setting them to `undefined`.
- **Solid Glass design** (`docs/DESIGN.md`): no `backdrop-filter`, no translucent surfaces (a test enforces this), capsule controls, labels on every control, color always paired with text, and `prefers-reduced-motion` respected.
- Demo uid is `demo`. Collections:
  - `users/{uid}` is the settings doc.
  - `users/{uid}/bags/{id}` holds bags.
  - `orders/{id}` holds orders (top level, `ownerUid` = uid).
- Imports use explicit `.ts`/`.tsx` extensions.

## Part A: logic hardening (the reviewer's findings) and contract additions

1. **Promote the order types.** Move `Order`, `OrderItem`, `OrderExtra`, and `Payment` into `src/types.ts`. Keep `src/lib/orders/types.ts` as a re-export so existing imports still work. Add `selfId?: string` to `Settings`. This is the person id that represents the app owner ("me"); `DEFAULT_SETTINGS` leaves it unset.
2. **Re-saving an order must not erase usage.** Change the options to `saveOrderOps(uid, order, meId, opts: { newBagId, existingBags: Bag[] })`. `existingBags` are my bags whose `orderRef.orderId === order.id`. For each item:
   - **I hold grams and a bag exists:** `update` only `grams`, `costCents`, `orderRef`, `name`, and `roaster`. Throw `SplitError` if the new grams are less than what's already consumed plus frozen.
   - **I hold grams and no bag exists:** `set` a new bag, exactly as today.
   - **I no longer hold grams but a bag exists:** `delete` it if it's untouched (consumedG 0 and no portions); otherwise throw `SplitError("bag already in use")`.
   - It stays **one batch**.
3. **`validateOrder` must also reject:**
   - a priced item whose allocated grams add up to 0,
   - extras greater than 0 when total allocated grams are 0,
   - non-integer or negative cents,
   - `qty` that isn't an integer ≥ 1,
   - `bagGrams` ≤ 0,
   - duplicate participants,
   - `alloc` keys for unknown item ids,
   - `fxRate` ≤ 0 or non-finite,
   - `tariffPct` < 0.
4. **Planner:** reject negative `desiredPerPersonG`, negative or non-integer `bagPriceCents`, and `participants.length !== people` in `planToOrder`.
5. **`recordPaymentOps`:** reject `from === to`, non-integer or non-positive amounts, and people who aren't in `participants`.
6. **`src/lib/writes/settings.ts`:**
   - `savePeopleOps(uid, people: Person[], selfId: string): WriteOp[]` returns **one** `set` (merge: true) on `users/{uid}` with `{ people, selfId, v: 1 }`.
   - `ensureSelf(settings, newId)` returns the settings plus a "Me" person (initials `ME`) when `selfId` is missing.
   - Reject an empty name, duplicate ids, or a malformed email.
7. **`editBag(ctx, bag, { roastDate?: DateKey | null; note?: string })`** in `usage.ts` returns one `update` op for the bag only (no log entry). It validates the date format. Orders create bags with `roastDate: null`, so this is how the user sets the roast date.

**Proof (unit tests, in addition to the existing ones, which must keep passing unchanged):**
- Re-save:
  - Save Order 1 (from `splits.test.ts`) as A, then apply a 15 g brew to A's 25 g bag with `logBrew`. Re-saving the same order keeps `consumedG` 15 on that bag.
  - Re-saving with A's Coffee X grams lowered to 10 throws `SplitError`.
  - Removing A from Coffee Y (bag untouched) produces a `delete` op for that bag.
- One test per new `validateOrder` rejection.
- Planner and payment rejections.
- `savePeopleOps` shape.
- `ensureSelf`.
- `editBag` shape and rejection of a bad date.

## Part B: screens

1. **People** (Settings → People, route `/settings/people`):
   - List the people with name, initials, and email.
   - Add, edit, and remove people in a Sheet. Removing a person who appears in any order is blocked, with a message.
   - On first open, call `ensureSelf` so "Me" exists.
   - Each save is one `savePeopleOps` commit.
2. **Orders tab** (`/orders`):
   - Orders newest first. Each row shows the title, date, item count, and **my share** (from `personShares` for `selfId`).
   - A "New order" FAB opens `/orders/new`.
   - Tapping a row opens `/orders/:id`.
3. **Order detail** (`/orders/:id`):
   - A per-item cost breakdown: coffee, tariff, and total.
   - A per-person table showing grams, coffee, extras, and total. Totals have tabular numbers, and every person's name is shown as text.
   - Links to my bags created from the order.
   - An "Edit" action.
   - Payments and balances are **not** in this stage (that's Stage 4). Show a read-only "Payments: coming in Stage 4" note.
4. **Order editor** (`/orders/new`, `/orders/:id/edit`):
   - **Fields:** title, date (default today), currency (USD default; 3-letter code), exchange rate (shown only when the currency isn't USD, labeled "USD per 1 {CUR}"), and tariff %.
   - **Participants:** a multi-select from People. Me is always included and can't be removed.
   - **Items:** roaster, name, grams per bag, quantity, and unit price in the order currency.
   - **Extras:** label and USD amount.
   - **Allocation grid:** one row per item, one column per participant.
     - Adding an item or a participant re-applies `equalAlloc` to the affected items.
     - Editing a cell calls `overrideAlloc`.
     - Each item shows "X of Y g allocated".
     - The grid scrolls horizontally on phones, with the first column sticky and a solid background.
   - **Live summary:** per-person totals and the order total from `personShares`, updated as you type.
   - **Validation:** `validateOrder` errors appear inline (`role="alert"`), and Save stays disabled until the order is valid.
   - **Save:** one `saveOrderOps` commit, with `viewerEmails` set to the participants' emails (excluding Me, and skipping people without an email). Then navigate to the order detail.
   - On edit, pass `existingBags` from `useBags()`. A `SplitError` from the re-save rules shows inline, and nothing is committed.
4. **Bag detail:** an "Edit" action opens a Sheet to set the roast date and note (`editBag`). Bags from orders show "From order: {title}" with a link.
5. **FAB shrink** (user decision): on pages with a FAB (Shelf, Orders), the FAB is full size at the top of the page. Once the large title scrolls out of view, the FAB hides and a compact 36px "+" button appears in the right corner of the sticky compact title bar.
   - It keeps the same `aria-label` and action.
   - Under reduced motion it switches instantly; otherwise it uses a 200ms scale/opacity transition.
   - Implement this as an optional `action` prop on `LargeTitle` (`{ label, icon, onClick }`) plus a `collapsed` state shared with `Fab` (a prop or context). Keep the jsdom guard where `IntersectionObserver` is missing (treat as not collapsed).

**Proof (jsdom tests in `src/views/*.test.tsx` against the memory repo):**
- **Create Order 1 through the UI** with People A (Me), B, C, D:
  - Save calls `repo.commit` **exactly once**, with 3 ops.
  - Afterward, the Shelf shows two new bags: 25 g with $/g from 1100 cents, and 66.7 g from 1268 cents.
  - The order detail shows totals **A $23.68, B $23.67, C $23.65, D $11.00** and order total **$82.00**.
- **Edit after a brew:** log a 15 g brew on the 25 g bag, then edit the order title and save. The bag still has 10 g left.
- **Validation:** an item with no grams allocated shows an alert, and Save stays disabled.
- **EUR order:** €50, rate 1.10, tariff 15 → the detail shows **$55.00 / $8.25 / $63.25**.
- **People:** removing a person used in an order is blocked.
- **FAB:** with a stubbed `IntersectionObserver` reporting the title as hidden, the compact header button renders with the label "New order" (Orders) or "Log brew" (Shelf), and the FAB doesn't.

## When done

Write and commit `docs/handoffs/CODEX-STAGE-3.RESULT.md`, keeping it under 25 lines:
- the commits you made,
- the test count (it was 158 on master; 151 if the private golden test skips in your checkout),
- the build results,
- any deviations and why,
- anything in this spec you think is wrong. **Report it; don't change the fixed numbers.**
