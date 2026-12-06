# Handoff: Stage 5 polish + Stage 6 (Firebase, sign-in, partner read-only access)

You are an external builder (Codex). This document is your complete spec. The orchestrator verifies and merges your branch; the user checks in at the end of the stage.

## Where you work

- **Checkout:** `/Users/danieldai/bbc-log-prebuild`, branch **`codex/stage-6`**, from master `9b98834`, which includes your Stage 5.
- **Never** touch `/Users/danieldai/bbc-log` or `/Users/danieldai/bbc-log-design`.
- **Never** switch branches, rebase, merge, `git push`, run `firebase deploy`, `firebase login`, or any command that changes a Firebase project, or create real Firebase or Google resources.
- **Never** commit `.env.local` or any keys. The real config comes from the user later; for builds, use placeholder env values or none.
- **This stage may change the shared contracts.** The orchestrator authorizes exactly the changes listed below, and only those.
- **Paths you may edit:**
  - `package.json`, `package-lock.json`: add `firebase` only, at the same major version as `/Users/danieldai/repos/marbles/package.json`. `npm install` needs network access.
  - `src/firebase.ts` (new), `src/data/**`, `src/auth/**`
  - `src/types.ts`: only Part B.4
  - `src/lib/**`: only the files Parts A and B name
  - `src/hooks/**`, `src/views/**`, `src/components/**` (no token changes), `src/App.tsx`, `src/main.tsx`, `index.html`
  - `firestore.rules`, `firebase.json` (rules path only, no hosting), and `.env.example`
  - `tests/rules/README.md`: a note that the emulator tests are deliberately absent (user decision).
  - `docs/handoffs/CODEX-STAGE-6.RESULT.md`
- **Read first:** `AGENTS.md`, `PLAN.md` (Architecture, Data model, Security rules sketch, Stage 6), `docs/DESIGN.md`. **Also read, read-only:** `/Users/danieldai/repos/marbles/src/data/firestoreRepo.ts`, `src/firebase.ts`, `src/auth/*` and `firestore.rules` for the proven idioms (popup sign-in, dynamic imports, App Check optional). Do not modify marbles.
- Commit with Conventional Commits, one logical change per commit, adding only your paths.
- Run `npm test`, `npm run lint`, `npm run typecheck`, `npm run format` and `npm run format:check` before **every** commit.
- Run `npm run build` and `VITE_DEMO=false npm run build` before your **final** commit. The second build must compile with no real config.
- **If you run low on time or context:** commit the completed green step and report the next step. Never leave uncommitted work.
- **If a requirement is impossible:** stop and explain it in the RESULT file.
- **User decision:** there are **no Firestore emulator tests** (no Java locally). The rules are verified by careful review plus the pure unit tests in Part C. Don't add `@firebase/rules-unit-testing`.

## Part A: Stage 5 polish (from review and QA)

1. `SettingsView` Appearance: don't disable the control while a save is pending (the handler already ignores clicks). Add a test: after arrow-key changes, focus stays on the selected option.
2. Order editor from router state: if an order with the planned id already exists, ignore the state, open an empty new order, and show a hint. Add a test.
3. Theme flash: `ThemeSync` writes the resolved preference to `localStorage['bbc-log-theme']`. A tiny inline script in `index.html` applies `data-theme` from it before React mounts. Add a test that ThemeSync writes the key.
4. Planner:
   - Row headers show the coffee name (or "Coffee N" while it's blank).
   - Roaster and name are required in the planner (inline error), so the editor never opens with a blank roaster.
   - At 390px, add enough padding that "System" in the Appearance control doesn't touch the edge.
5. Unit test for `src/lib/planner/save.ts`.

## Part B: Firebase data layer and sign-in

1. **`src/firebase.ts`**
   - Lazily initializes the app from `VITE_FIREBASE_*`, Firestore with `persistentLocalCache` (multi-tab), and Auth.
   - Optional emulator wiring if `VITE_USE_EMULATOR=true`.
   - Optional App Check, as in marbles.
   - **It's imported only through dynamic `import()`** from the non-demo branches of `RepoProvider` and `AuthProvider`.
2. **`src/data/firestoreRepo.ts`** implements the existing `Repo` interface 1:1 on Firestore:
   - **`commit(ops)`:** one `writeBatch`, translating each op and sentinel:
     - `set` with or without merge, `update` with dotted field paths, `delete`
     - `increment` → `increment()`, `arrayUnion` / `arrayRemove` → the Firestore versions
     - `deleteField` → `deleteField()`, `serverTime` → `serverTimestamp()`
     - Sentinels nested inside maps in `set` data are translated recursively.
     - It rejects more than 500 ops before calling Firestore.
     - **Offline semantics:** Firestore applies the write locally the moment `batch.commit()` is called, and snapshot listeners fire immediately. `commit` must therefore **resolve right after `batch.commit()` is invoked** (don't await the server ack), so the UI never hangs offline.
     - A later rejection (rules, network) is reported through a new `onWriteError` channel (B.3).
     - It still **rejects synchronously** for errors thrown while building the batch.
   - **`subscribeDoc` / `subscribeCollection`:** `onSnapshot` with `includeMetadataChanges: true`, passing `meta.fromCache`. `where` clauses map to `where()`, with `__id` mapped to `documentId()`. Collections return only direct children keyed by id. Strip `updatedAt`-style server fields only if you add any (none are required).
   - **`getCollection`:** use `getDocsFromServer` when online, falling back to `getDocs` when offline. Imports must never plan from a partial cache.
3. **Contract additions** (authorized):
   - `Repo.onWriteError?(cb: (e: Error) => void): Unsubscribe` in `src/data/repo.ts`. The memory repo implements it as a no-op registry.
   - A small app-level banner component (`WriteErrorBanner`, solid surface, `role="alert"`) shows "A change couldn't be saved: {message}" with a dismiss button.
4. **Order `people` snapshot** (authorized type change in `src/types.ts`):
   - Add `people?: Record<string, { name: string; initials: string; email?: string }>` to `Order`.
   - `saveOrderOps` (in `src/lib/splits`) writes the current names, initials and emails of the order's participants into it, so partners (who can't read the owner's People settings) see names.
   - Views prefer `order.people[id]` when present, fall back to settings, then to "Unknown".
   - Add a unit test and keep the existing tests green, updating `saveOrderOps` callers only as needed for the new field.
5. **Queries:**
   - The owner's orders query is `orders` with `where('ownerUid','==',uid)`.
   - Hooks must pass this `where` (the rules require constrained queries).
   - Replace any hardcoded `'demo'` fallback in hooks with the signed-in uid. In demo mode the uid is still `'demo'`.
6. **Auth:**
   - `src/auth/firebaseAuth.ts` handles Google sign-in with **popup only**, plus sign-out.
   - `AuthProvider` uses it when `!isDemo`. `AuthGate` shows a Solid Glass sign-in screen ("Sign in with Google", the app name, one line about what the app does) instead of the Stage 0 placeholder.
   - Settings gets an **Account** row (the signed-in email, "Sign out").
   - Error messages are human-readable: popup blocked, closed, offline.
7. **Demo stays Firebase-free:** add `src/data/noFirebaseInDemo.test.ts`. It scans `src/**/*.{ts,tsx}` and fails if any file other than `src/firebase.ts`, `src/data/firestoreRepo.ts` and `src/auth/firebaseAuth.ts` has a static `import ... from 'firebase/...'`. It also fails if those three files are imported statically anywhere (only `import()` is allowed).
8. **Translation tests:** add `src/data/firestoreRepo.test.ts` with `vi.mock('firebase/firestore')`.
   - Assert each op and sentinel maps to the right Firestore call and arguments (dotted update keys preserved, nested sentinels translated, merge flag passed).
   - Assert `commit` resolves without waiting for the mocked commit promise, and that a later rejection reaches `onWriteError`.
   - Assert `where`/`__id` translation, `includeMetadataChanges`, and the `fromCache` pass-through.

## Part C: partner read-only access

1. **`firestore.rules`.** Model it on marbles' rules style.
   - **Under `users/{uid}`:** the owner can read and write `users/{uid}` and `users/{uid}/{document=**}`. Validate shapes for the settings doc (keys `people`, `selfId`, `rollingMonths`, `theme`, `v`), bags (the keys of the `Bag` type, `grams` a number ≥ 0, `costCents` an int ≥ 0, `portions` a map), and month logs (`entries` a list of at most 2000 entries, `v == 1`). Shape checks may be pragmatic (key allow-lists and basic types), but every client write the app makes must pass them.
   - **`orders/{id}` create:** allowed if `request.resource.data.ownerUid == request.auth.uid`.
   - **`orders/{id}` update/delete:** allowed if `resource.data.ownerUid == request.auth.uid`, and the update must keep `ownerUid` unchanged.
   - **`orders/{id}` read:** the owner, or a signed-in user with `request.auth.token.email_verified == true` and `request.auth.token.email.lower() in resource.data.viewerEmails`.
   - **Order shape:** key allow-list including `people`; `viewerEmails` a list of at most 20 strings; `payments` a list of at most 500 entries; `v == 1`.
   - Deny everything else.
   - At the top of the file, include a comment table listing every write the app makes (builder, path, keys) and which rule allows it.
2. **`src/lib/access/index.ts` (pure)** mirrors the read rule for the client:
   - `canReadOrder(order, viewer: { uid, email, emailVerified })`
   - `viewerPersonId(order, email)`: the participant whose `order.people[id].email` matches, case-insensitive.
   - Unit tests cover the owner, a listed verified partner, an unverified email, an unlisted email, and case differences.
3. **Partner view:**
   - Signed-in users also subscribe to `orders` with `where('viewerEmails','array-contains', lowerEmail)`.
   - The Orders tab gets a **"Shared with me"** section that lists those orders read-only: detail and shares visible, but no Edit, Record or Delete buttons.
   - The Balances screen gains a partner section, "With {owner}", that computes `pairBalances` from shared orders. Use the viewer's person id, named from `order.people`, and present the result from the viewer's perspective ("You pay Daniel $12.00").
   - The partner never writes.
   - In demo mode, the demo user's email is `demo@example.com`. Add a demo-only seeded shared order (owned by `'someone-else'`, with `demo@example.com` in `viewerEmails`) **only** in tests, not in real data.

**Proof (fixed; jsdom against the memory repo unless stated):**
- `firestoreRepo.test.ts` translation assertions as in B.8.
- `noFirebaseInDemo.test.ts` passes.
- **`access` unit tests:** the owner can read; `b@example.com` listed and verified can read; `B@Example.com` (different case) listed and verified can read; unverified can't; unlisted can't.
- **Shared order:**
  - A memory-repo order owned by `'owner-1'` with `people` {o: Daniel, d: Me(demo@example.com)}, `viewerEmails ['demo@example.com']`, an $80.00 item split 50/50, and Daniel paying the seller $80.00. It appears under "Shared with me" for the demo user with **no Edit, Record or Delete buttons**.
  - Balances shows **"You pay Daniel $40.00"**.
- **Names snapshot:** after saving Order 1 (A–D) the order doc contains `people` with all 4 names, and the order detail shows names when the settings people list is empty.
- **Polish tests from Part A.**

## When done

Write and commit `docs/handoffs/CODEX-STAGE-6.RESULT.md` (under 30 lines) covering:
- your commits
- the test count (241 passed plus 7 skipped in your checkout before you start)
- build results
- the exact list of env vars the user must set
- the Firebase console steps the user must do (enable Google sign-in, add authorized domains, create Firestore in production mode, publish `firestore.rules` **by hand**). These are instructions for the user; don't perform them.
- deviations
- anything in this spec you think is wrong
