# BBC Log: Coffee Purchase and Usage Log

A small web app that replaces the `DD-Inventory` sheet and the split tabs (`Big Sur 1 26 26`, `May Shenanigans`, `TPC ded`). It tracks the bags I hold, every brew I log, group orders split with friends, who owes whom, and monthly spend.

Technical template: `~/repos/marbles` (React 19 + Vite + TypeScript, installable as an app, Firebase Auth + Firestore on the free Spark plan, GitHub Pages). It borrows the same `Repo` interface, demo mode, pure `src/lib`, and one-batch-per-action writes.

## Decisions (from the user, 2026-12-04)

| Topic | Decision |
|---|---|
| "Batching transactions" | Database writes: every user action is **one atomic Firestore `writeBatch`**, saved optimistically (the UI doesn't wait for the server). |
| Users | Only I write. Partners **sign in with Google** and get **read-only** access to orders their email is listed on. |
| v1 scope | Inventory, usage log, group splits, settlement, order planner, foreign currency/tariff/shipping, dashboard. **Not included:** the retail pricing calc (`TPC ded` rows 27–28). |
| Usage logging | A log entry for each brew (grams from a bag) plus manual corrections (weigh the bag, enter grams left). |
| Split storage | Orders store the **whole bag** (total grams and price). Each person's share is derived. |
| Rounding | Equal auto-split by default; I can override any person's grams on any item. |
| Shipping, tariff, extras | Split **in proportion to each person's grams**. |
| Exchange rate | Entered by hand on each foreign-currency order. |
| Settlement | **Several payers** per order are allowed. Net who-owes-whom is tracked **across orders**. |
| Frozen coffee | A first-class state: grams move between the shelf and the freezer. |
| Backend / hosting | A new Firebase project (Spark plan) and GitHub Pages + Actions CI, both set up like marbles. |
| Import | **Inventory sheet only.** Past split rows import as solo bags of my share; the comment ("jeff, reece") becomes the note. No past split records. |
| Monthly average | Show both: **total ÷ months with purchases** (the old ÷3 was a stale formula) and a **recent rolling average**. |
| Proof of functionality | **Unit tests** on pure logic, plus **golden tests** that reproduce numbers from the real sheets. |
| Process | Lightweight: this file, built directly, with no orchestrator, lead docs, or credit tracking. |
| Rolling average (D1) | A **setting** (`rollingMonths`, default 3). |
| Brew storage (D3) | **One document per month**, appended to (see "Usage storage" below). |
| Repayments (D4) | **Only inside an order.** Each payment belongs to one order; balances across orders are the sum of each order's net. |
| Golden fixtures (D5) | **Kept out of git** (`tests/fixtures/private/`, gitignored). Golden tests skip when the fixture is missing, so they run locally and are skipped in CI. |
| Rules tests (D6) | **Yes.** Firestore rules tests in Stage 6, run in CI (no Java locally). |
| Brew quick-log (D7) | Defaults to the **last dose used for that bag** (or portion), with a one-tap repeat. |
| Rolling window (D1a) | **Includes the current month** (with 3 months on 2026-12-04, that's Oct–Dec). |
| Frozen portions (D2) | Freezing moves grams off the shelf into **one or more portions**: one bulk portion, or several vials. Portions appear on their own **Freezer** list, linked to their bag. Brews are logged **straight from a portion**. A portion's **roast age stops at the day it was frozen**. Portions keep the bag's $/g; stock shows **shelf and frozen separately**, and both count as on hand. |
| Split tabs (D5a) | **Not used as test sources.** Stages 3–5 are proven with invented, committed data; only the inventory golden uses your real sheet. |

There's no thaw action in v1, because you brew from frozen. If you want one later, a thawed portion's age would resume as "rest days before freezing + days since thaw".

## Architecture

- **Client only.** No Cloud Functions (Spark plan). All math lives in `src/lib/**`, which is pure TypeScript (no React, no Firebase) and fully unit-tested.
- **`Repo` interface** (`src/data/repo.ts`) has two versions: one backed by Firestore, and an in-memory one backed by localStorage for demo mode (`VITE_DEMO=true`). Demo mode never loads Firebase code. Views use hooks only.
- **Writes:** each user action goes through a **pure write builder** in `src/lib/writes` that returns a list of operations. The repo commits that list as **one `writeBatch`**. Because the builders are pure, unit tests can show that each action produces exactly one batch with the right contents.
- **Conflict-free fields:** usage changes use `increment()` and `arrayUnion()`/`arrayRemove()`, so writes made offline on two devices merge instead of overwriting each other.
- **Routing:** HashRouter. Vite `base: '/bbc-log/'`. Popup sign-in only.

### Data model (Firestore)

```
users/{uid}                 settings: people[{id,name,initials,email?}], rollingMonths, v
users/{uid}/bags/{bagId}    one bag I hold (my share of an order item, or an imported row)
users/{uid}/logs/{YYYY-MM}  that month's usage entries (brews, corrections, freezes)
orders/{orderId}            one whole group order, including its payments; ownerUid + viewerEmails[] gate reads
```

- **Bag:** `seq` (the sheet id), roaster, name, distributor, `roastDate` (`YYYY-MM-DD` or null), `purchased` (`YYYY-MM`), `grams` (my share), `costCents` (my share, integer cents), `consumedG` (shelf), `lastDoseG?` (quick-log default), `note`, optional `orderRef {orderId,itemId}`, `archived`. The canonical shapes live in `src/types.ts`.
  - `portions{portionId: {grams, consumedG, frozenOn}}`: frozen portions are stored inside the bag doc, so freezing is a single document update.
  - Derived values, never stored:
    - frozen = Σ (portion grams − portion consumed)
    - shelf = grams − consumedG − Σ portion grams
    - current = shelf + frozen
    - $/g = cost ÷ grams
    - Roast age: shelf = today − roastDate; portion = frozenOn − roastDate.
  - A bag stays active while its shelf **or** any portion has grams left.
- **Log entry:** `{id, at, bagId, portionId?, kind: 'brew'|'correct'|'freeze', grams, note?}`.
  - A freeze entry records the grams moved and the portion ids it created.
  - A correction stores the **difference** from what the app expected, so the log stays additive and replayable.
- **Order:**
  - Basics: `title`, `date`, `currency`, `fxRate`, `tariffPct`
  - `items[{id, roaster, name, bagGrams, qty, unitPrice}]`
  - `extras[{label, amountCents}]` (shipping, etc.)
  - `participants[personId]`
  - `alloc{itemId:{personId:grams}}` (starts as an equal split; I can override it)
  - `payments[{id, from: personId, to: 'seller' | personId, amountCents, at}]` covers both paying the seller and paying people back for this order
- **Where each action writes:**
  - Saving an order writes the order doc **and** my bag docs for my allocated grams, in one batch.
  - A brew writes an `arrayUnion` on `logs/{month}` and an `increment(consumedG)` on the bag, in one batch.

### Usage storage trade-off (D3)

| Option | Reads (2 brews/day, 6-month dashboard) | Edit or delete one entry | Offline merges |
|---|---|---|---|
| **One doc per month (recommended)** | 6 | `arrayRemove` + `increment(−g)`, 1 batch | Safe (`arrayUnion` + `increment`) |
| One doc per brew | ~360 | Delete the doc + `increment`, 1 batch | Safe |

A month is about 60 entries × ~100 bytes, far below Firestore's 1 MB document limit. One document per month matches marbles' "few large documents" rule and keeps the dashboard to one query.

### Security rules (sketch)

- `users/{uid}/**`: read and write by the owner only, with every field shape-checked, as in marbles.
- `orders/{id}`:
  - The owner can create, update, and delete.
  - A partner can **read** if `request.auth.token.email in resource.data.viewerEmails` and `email_verified`.
  - The partner query is `where('viewerEmails', 'array-contains', email)`.

## Stages

Each stage ends with a **Proof** section: named test files and the exact numbers they must hit. A stage is done only when its proof passes and `npm test`, `npm run lint`, `npm run typecheck`, `npm run format:check`, and both builds (`npm run build` and `VITE_DEMO=false npm run build`) pass.

### Stage 0: Scaffold

- Copy the marbles tooling: Vite, TS configs, ESLint, Prettier, Vitest (`TZ=America/Los_Angeles`), HashRouter, PWA plugin, and CI workflow.
- Write the `Repo` interface with an in-memory version and demo-mode auth.

**Proof:**
- `src/data/memoryRepo.test.ts` shows that a write commits all of its operations, or none of them if one is invalid.
- A subscriber sees the result exactly once per batch.

### Stage 1: Domain core and inventory import (pure)

- `src/lib/inventory`: computes current grams, $/g, and days since roast as of a date. Frozen grams are part of current.
- `src/lib/import`: a CSV parser for the inventory tab.
  - It works out the roast **year**. Rows that have "days of roast" filled in are checked against it; the sheet is dated 12/4/2026. A blank roast date (rows 43–46) imports as `null`.
  - `$5`-style and `$0.00` costs are both accepted.
  - Roaster and seller names are matched without regard to capitalization ("datura" = "Datura"); the first spelling seen is the one displayed.
- `src/lib/stats`: stock on hand, total spend, spend per month, average over months with purchases, rolling average (D1).

**Proof:**
- `tests/golden/inventory.golden.test.ts` imports `tests/fixtures/private/dd-inventory.csv`, which is gitignored (D5). The test is wrapped in `describe.skipIf(!fixtureExists)`, so CI skips it and logs that it did. It must reproduce:
  - **46 bags**; Σ grams **5072.1**; Σ current **3350.8 g**; Σ cost **$668.70**.
  - Spend by month: Jul **$21.75**, Aug **$142.40**, Sep **$68.56**, Oct **$96.40**, Nov **$166.94**, Dec **$172.65**.
  - Average over months with purchases **$111.45**. Rolling average with `rollingMonths = 3` as of 2026-12-04 (Oct–Dec): **$145.33**.
- `src/lib/stats/stats.test.ts` (committed, synthetic data): changing `rollingMonths` changes the window; a month with no purchases counts as $0.
  - Roasters group to **Datura $66.56** (6 bags) and **Moonwake $106.00** (2 bags), even though the sheet mixes capitalization.
  - Every row's `current`, `$/g` (to 3 decimals), and `days of roast` match the sheet as of 2026-12-04. For example: row 8 (Datura GV Oma, roasted 7/15) = **142**, row 42 (Moonwake, 11/25) = **9**, and rows that are finished or have no roast date = N/A.

### Stage 2: Inventory and usage logging (batched writes)

Screens:
- **Shelf:** active bags with grams left, $/g, and roast age, sorted by roast date.
- **Bag detail:** shows the bag's log entries.
- **Log brew:** pick a bag or a frozen portion, enter grams (D7), save.
- **Correct:** enter the weighed grams for the shelf or for a portion; the app stores the difference.
- **Freeze:** take N grams off the shelf as one bulk portion, or as K vials of G grams each.
- **Freezer:** lists every portion with grams left, roast age at freezing, and a link to its bag.
- **Import screen:** load the CSV and see a preview with totals before committing (one batch per 450 bags).

Write builders live in `src/lib/writes/usage.ts`. Firestore version and rules come later; this stage runs against demo mode.

**Proof:**
- `src/lib/writes/usage.test.ts`: brew (from the shelf and from a portion), correct, freeze, and delete each produce **exactly one batch**, with the expected `increment` and `arrayUnion`/`arrayRemove` operations.
- `src/lib/inventory/replay.test.ts` replays a scripted log on a committed, invented bag (750 g, roasted 2026-11-25) and must reach these numbers:
  - Three 15 g brews: shelf **705**.
  - On 2026-12-04, freeze one 200 g portion plus 4 × 18 g vials: shelf **433**, frozen **272**, current **705**. Five portions now exist.
  - Brew 18 g from one vial: that vial is used up and drops off the Freezer list; frozen **254**, current **687**.
  - On 2026-12-20: shelf roast age **25** days, and every portion's age is still **9** days.
  - Weighing the shelf at 430 g logs a correction of **+3 g consumed** (shelf drops from 433 to **430**).
  - Deleting the vial brew restores frozen to **272**.
  - Freezing more grams than the shelf holds is rejected and produces no batch.
- An RTL test of the log-brew screen against the in-memory repo: the shelf updates before the save resolves (optimistic update).

### Stage 3: Group orders and splits

- **Order editor:** items (whole bag), currency + exchange rate, tariff %, extras, participants, and an editable allocation grid with an equal split by default.
- On save, the order doc and **my bag docs** are written in one batch. Each bag's cost includes its share of tariff and extras, spread by grams, so $/g on the shelf is the true landed cost.
- `src/lib/splits` handles allocation, cost per gram, extras split by grams, and rounding.
  - Rounding uses largest remainder: round every share down to the cent, then hand the leftover cents one at a time to the largest remainders. Ties go in participant order.
  - Each order's shares add up to its total exactly.

**Proof:** `src/lib/splits/splits.test.ts` uses invented people A–D and hand-calculated numbers:
- **Order 1 (USD):**
  - Coffee X: 100 g for $40, split among A, B, C, D → **25 g / $10.00** each.
  - Coffee Y: 200 g for $30, split among A, B, C → **66.7 / 66.7 / 66.6 g**. Cost follows grams (10.005 / 10.005 / 9.99, then largest remainder, ties to A): **$10.01 / $10.00 / $9.99**.
  - **$12 shipping** split by grams (A and B have 91.7 g, C has 91.6 g, D has 25 g) → **A $3.67, B $3.67, C $3.66, D $1.00**, totaling exactly **$12.00**. Order totals: **A $23.68, B $23.67, C $23.65, D $11.00** (= $82.00).
- **Order 2 (EUR):** €50 at a rate of 1.10 → **$55.00**; 15% tariff → **$8.25**; total **$63.25**.
- **Override:** in a 100 g bag split among A, B, C, setting B to 50 g leaves **A 25 g, C 25 g**, and costs and extras follow the grams.
- **Over-allocation:** grams that add up to more than the bag are rejected.
- **Saving writes one batch:** saving Order 1 as A (me) produces **one batch** with the order doc plus **2 bag docs**. My extras are spread across my bags by grams, so the bags are **25 g at $11.00** (1000 coffee + 100 extras) and **66.7 g at $12.68** (1001 coffee + 267 extras), totaling **$23.68**.

### Stage 4: Settlement

- Payments live inside each order (D4). Several people may pay the seller, and repayments are recorded on the order they cover.
- `src/lib/settle` calculates each person's net per order (paid − owed), adds those up across orders, then produces a minimal list of who pays whom.
- **Balances** screen, with a "record payment" action on an order (one batch).

**Proof:** `src/lib/settle/settle.test.ts` uses invented data:
- **Two payers:** a $100 order, shared $25 each by A, B, C, D; A paid the seller $60 and B paid $40.
  - Nets: **A +$35, B +$15, C −$25, D −$25**, summing to **$0**.
  - Settle-up, from largest debt to largest credit (ties in participant order): **C → A $25, D → A $10, D → B $15**.
- Recording C → A $25 on that order leaves **A +$10, B +$15, C $0, D −$25**.
- **Across orders:** B is +$20 on one order and −$20 on another, so the total is **$0** and no settle-up line appears.
- **Property test:** random orders always net to $0 within 1¢.
- A property test: random orders always net to $0 within 1¢.

### Stage 5: Order planner

- A draft order: desired grams per person and number of people. It shows bags needed, the actual split, cost per person, and the "next lowest split" (the most grams per person with one fewer bag).
- A draft can be turned into a real order.

**Proof:** `src/lib/planner/planner.test.ts` uses invented coffees for 5 people:
- **Coffee P** (125 g bag, $40): 50 g each needs 250 g → **2 bags**, **$80.00** total, **$16.00** per person, next lowest **25 g**.
- **Coffee Q** (250 g bag, $30): 50 g each → **1 bag**, **$6.00** per person, next lowest **n/a** (0 bags).
- **Coffee R:** 0 g each → **0 bags**, $0.
- **Plan totals:** **100 g** per person, **$110.00** total, **$22.00** per person.
- **Turning the plan into an order** gives an order whose equal split matches the plan's per-person grams and dollars.

### Stage 6: Firebase and partner read-only access

- Firestore `Repo` version (real `writeBatch`, subscriptions that track server confirmation like marbles).
- `firestore.rules` and the partner sign-in flow; partners see the "My orders and balances" view only.
- **People** settings: name, initials, email.

**Proof:**
- `src/lib/visibility.test.ts`: the viewer filter shows a partner only the orders that list their email, and the net from those matches Stage 4.
- `tests/rules/firestore.rules.test.ts` (D6, runs in CI) covers:
  - The owner can read and write.
  - A listed partner can read but not write.
  - An unlisted or unverified email is denied.
  - A bad shape is rejected.

### Stage 7: Dashboard and deploy

- Dashboard: stock on hand (shelf / frozen), spend per month, both averages, spend by roaster and seller, $/g trend, oldest open bags by roast age, and my open balances.
- Deploy: GitHub Pages and rules (pushing and changing GitHub or Firebase settings only with your OK).

**Proof:** `tests/golden/dashboard.golden.test.ts` feeds the imported fixture through the dashboard's data builder and asserts the Stage 1 numbers, plus:
- Top roaster by spend: **TPC, $161.57**.
- Shelf/frozen split after the Stage 2 replay script.

### Stage 8: Sellers, receiving, and per-bag peak windows

Decisions (user, 2026-12-09):

| Topic | Decision |
|---|---|
| Seller | Orders keep their **title** and gain a **Seller** field (a shop or a method, e.g. "Reddit group buy"). Bags take their seller (`distributor`) from it. Orders saved before this stage fall back to their title. |
| Order status | **Ordered** or **Received**, for the **whole order**. New orders start as Ordered. Orders saved before this stage count as Received. |
| In-transit coffee | Only received coffee is on the Shelf. Bags from an Ordered order are left out of the Shelf, the Freezer, the brew picker, stock on hand, "Oldest open bags", and **spend**. They count toward spend in the **month they were received**. Balances and payments ignore status. |
| Peak window | Each bag has two optional, hand-entered fields: **peak starts on day** and **past peak starts on day**. A bag with neither shows only "N days off roast", with no band label or dot. |
| Shelf order | Active bags are listed **oldest roast first**, with undated bags last. Finished bags stay newest first. |
| Tab highlight | A bag's page highlights the tab it was opened from (Freezer or Shelf). Opened any other way, it highlights Shelf. Tapping the highlighted tab goes back to its list. |
| Tappable rows | Every row that links or acts shows a `›` chevron, app-wide. |

**Data model** (all new fields optional, so existing documents stay valid without a migration):
- Order: `seller?: string` (missing means use `title`), `status?: 'ordered' | 'received'` (missing means received), `receivedOn?: DateKey`.
- Bag:
  - `inTransit?: true`. Missing means the bag is on hand. It's copied onto the bag so the Shelf never has to load orders, and it's always changed in the same batch as the order's status.
  - `peakFromDays?: number` and `pastPeakFromDays?: number`. Whole numbers from 0; if both are set, peak must come first.
  - `purchased` is the month of `receivedOn` when the order was received in this stage, otherwise the order's month.
- `firestore.rules` accepts and type-checks the new fields. **The user deploys the updated rules** with or before this release.

**Behavior:**
- **Order editor:** a Seller field. Saving an Ordered order writes your bags with `inTransit: true`.
- **Re-saving an order** keeps each bag's usage, roast date, note, peak fields, and transit state.
- **Planner:** "Continue to order" makes an Ordered order.
- **Orders list:** each row reads "Seller · date · N items" and shows an **Ordered** or **Received** label in text. Shared orders show the same label.
- **Order detail:** shows the status, and "Received Dec 9" once received.
  - The owner gets **Mark received**. It opens a sheet with the received date (default today) and, for each of your bags, its roast date and both peak days, all optional.
  - Saving the sheet is **one batch**: it updates the order, clears `inTransit`, sets `purchased`, and writes whichever bag fields were entered.
  - **Mark as not received** reverses it in one batch, but only while none of the order's bags have any usage.
- **Bag page:** Edit bag gets both peak fields. A bag still in transit shows "On the way" in place of its Shelf and Frozen stats, and has no brew, correct, or freeze actions (the usage builders also reject it). The back link names where the bag was opened from: Shelf, Freezer, or its order. A bag opened from its order highlights Orders.
- **Age bands:**
  - Before peak starts: Resting.
  - From the day peak starts: Peak.
  - From the day past peak starts: Past peak.
  - With only one field set, only the bands it defines apply. Outside them, the label is just the days.
  - Freezer labels use the bag's window with the age at freezing.
- **Settings:** People and Import show the chevron like every other tappable row. The manual `›` on Stats' "View balances" row is removed so it doesn't appear twice. The Orders balance card isn't a list row, so it keeps its own `›`.
- **Tab bar:** `/bag/:id` highlights Shelf, or Freezer when opened from the Freezer (passed in router location state). `/balances` highlights Orders, and `/import` highlights Settings.

**Build split** (paths don't overlap, and each builder commits only its own):
1. **Contracts and logic first:** `src/types.ts`, `src/lib/**` (splits, shelf, stats, the new `src/lib/writes/receive.ts`), and `firestore.rules`.
2. **Then in parallel:**
   - **Orders UI:** the order editor, order detail, Orders list, planner hand-off, the receive sheet, and `EditBagSheet`.
   - **Navigation UI:** `TabBar`, `ListRow` and `Card.css`, links in Freezer, Shelf, and Stats, Settings, and `BagView`.

**Proof:**
- `src/lib/splits/splits.test.ts`:
  - Saving Order 1 as Ordered with seller "Roastful" gives **2 bags** with `distributor: 'Roastful'` and `inTransit: true`, costing **$11.00** and **$12.68** as before.
  - An order without a seller gives bags whose distributor is its title.
  - Re-saving keeps the roast date and peak fields.
- `src/lib/writes/receive.test.ts`:
  - Receiving Order 1 on 2027-01-03 is **exactly one batch** with 1 order update and 2 bag updates; the bags end up with `purchased: '2027-01'` and no `inTransit`.
  - Undo is rejected once a bag has a brew.
  - Receiving an order that's already received is rejected and produces no batch.
- `src/lib/shelf/shelf.test.ts`:
  - The Shelf hides in-transit bags.
  - Sort: roasts 11-01, 10-15, none, 11-20 list as **10-15, 11-01, 11-20, none**.
  - With peak from day **5** and past peak from day **20**: day 4 is Resting, days 5 and 19 are Peak, day 20 is Past peak, and a bag frozen at 12 days reads "Peak · frozen at 12 days".
  - With no fields set, day 44 reads "44 days off roast" with no band.
- `src/lib/stats/stats.test.ts`: an in-transit $40 bag adds **$0** to spend and stock. Once received in January, it adds **$40.00** to January.
- The Stage 1 and Stage 7 goldens are unchanged.
- RTL tests:
  - Tab highlight for `/bag/x` (Shelf), `/bag/x` opened from the Freezer (Freezer), `/balances` (Orders), and `/import` (Settings).
  - Chevrons on People and Import.
  - Mark received moves a bag onto the Shelf before the save resolves.
- Full check run and a browser pass at 375px.

## Out of scope for v1

- Retail pricing calc (loss multiplier, packaging, labor, MSRP, margin).
- Importing past split tabs as orders.
- Partners logging their own usage.
- Fetching exchange rates automatically.
