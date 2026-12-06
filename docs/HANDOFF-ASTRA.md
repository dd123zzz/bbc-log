# Handoff: take over BBC Log (for a GPT-6.2 Astra agent)

You are the **orchestrator** from this point. The previous orchestrator (Grok, in Cursor) is out of credits. Read this file, then `AGENTS.md`, `HANDOFF.md`, and `PLAN.md` before doing anything else.

The user checks in at the **end of every stage**. Do not start the next stage, merge to `master`, push, or deploy without an explicit yes.

## Hard rules (do not break these)

- **Never deploy.** No `git push`, no `firebase deploy`, no `firebase login`, no GitHub or Firebase console changes. The user does every console click.
- **Never commit** `.env.local`, `tests/fixtures/private/**`, or keys. Never print `.env.local`.
- **Never** `git push --force`, hard-reset, or skip hooks.
- Demo mode (`VITE_DEMO` not exactly `false`) must never load Firebase. A test enforces dynamic-import-only.
- One user action = one batch from a pure builder in `src/lib`. `src/lib/**` is pure TypeScript and unit-tested.
- No `backdrop-filter` and no translucent surface backgrounds. `src/styles/noGlass.test.ts` enforces this.
- Builds hang in the agent sandbox. Run `npm run build` and `VITE_DEMO=false npm run build` unsandboxed.
- There is **no Java** on this Mac. Do not add Firestore emulator rules tests. The user chose unit tests plus review instead.
- Coding that is more than a small fix goes to **Codex (GPT-6.2 Sol, high effort)** via a handoff doc on a branch in the prebuild worktree, the same way Stages 3–6b were built. You write the spec, verify, review, and merge only after the user says yes. You do not write app code yourself unless the user asks you to fix something small.

## Where the code is

Three git worktrees. Do not mix them up.

| Path | Branch | What it is |
|---|---|---|
| `/Users/danieldai/bbc-log` | `master` @ `d1ba905` | The app the user thinks of as current. Stages 0–5 are merged. Stage 6 and 6b are **not** on master yet. |
| `/Users/danieldai/bbc-log-prebuild` | `codex/stage-6b` @ `ed361e7` | Codex's checkout. Contains Stage 6 **and** Stage 6b, which master does not. This is the code to verify and, after the user agrees, merge. |
| `/Users/danieldai/bbc-log-design` | `design/bingbong` @ `bc5374f` | Parked visual redesign. **Do not merge. Do not edit** unless the user asks. They will decide after all features are done. |

Other branches (`codex/stage-3` through `codex/stage-6`, `prebuild/lib-3-5`) are already merged or superseded. Leave them.

`node_modules` in the prebuild and design worktrees may be a symlink to the main checkout. After merging Stage 6, master needs `npm install` because `firebase` is a new dependency.

## What is already built (on master)

A coffee purchase and usage log. React 19, Vite, TypeScript, HashRouter, plain CSS ("Solid Glass": opaque floating capsule UI). Data goes through a `Repo` interface. Demo mode uses an in-memory store persisted to `localStorage` key `bbc-log-demo`.

- **Stage 0–1:** scaffold, batched writes, inventory import, spend stats. Golden test on the user's real sheet (gitignored `tests/fixtures/private/dd-inventory.csv`): 46 bags, 3350.8 g on hand, $668.70.
- **Stage 2:** Shelf, Freezer, bag detail, brew / correct / freeze / delete, CSV and paste import. Re-import **skips** bags already in the app unless the user opts in and confirms.
- **Stage 3:** People, group orders, allocation grid, splits. Re-saving an order must not wipe grams already consumed.
- **Stage 4:** Payments inside an order. Balances are **pairwise** (only people who share an order). Offsetting debts can be closed out in one batch. Partial payments only when all of a pair's debts go the same direction.
- **Stage 5:** Order planner at `/orders/plan`. "Continue to order" pre-fills the editor; nothing is saved until Save. Settings has Light / Dark / System.

Product decisions that override earlier PLAN.md text if they conflict:

- Money is integer cents. Grams are numbers rounded to 0.1.
- Payments exist only inside orders. No standalone transfer documents.
- Adding or removing a participant re-splits every item evenly, even if grams were edited by hand.
- Finished bags sit in a collapsed "Finished" section.
- The floating action button shrinks into the compact title bar on scroll.
- Planner drafts are not saved. Leaving the page asks "Discard plan?" if anything was typed.
- Roast-age chips: resting 0–7 days, peak 8–45, past peak 46+.

## What Stage 6 and 6b added (on `codex/stage-6b` only)

Stage 6 (`4997931`..`d83d76f` area, then fixes): Firestore `Repo`, Google sign-in, security rules, "Shared with me".

Stage 6b (`15e99fb`..`ed361e7`) **replaces** the Google and email-viewer parts. Read `docs/handoffs/CODEX-STAGE-6B.md` and `CODEX-STAGE-6B.RESULT.md` in the prebuild worktree. Summary:

- **Email and password only.** Sign in, create account, forgot password. Google code is removed. No email verification for anyone.
- **Partners need the owner's approval.** Flow: owner taps Invite on a person → sends code `XXXX-XXXX-XXXX` → partner signs up and enters the code → owner sees "Claimed by {email}" and Approves or Rejects. Approving writes that account's **uid** onto the person and onto every order they are on (`viewerUids`), in one batch. Revoke removes it from all orders in one batch.
- **Emails are never used for access.** Signing up with someone else's email grants nothing.
- Firestore rules: owner owns `users/{uid}/**`. Orders are readable by the owner, by a uid in `viewerUids`, or when the document does not exist yet (`resource == null`, so opening a just-saved order is not denied). Invites are gettable by any signed-in user (the code is the secret); listing is constrained; claim and approve transitions are locked down.
- Sign-out clears IndexedDB persistence so the next account does not see the previous cache.
- A partner only sees orders whose owner they have an **approved** invite from, so a stranger cannot push an order into "Shared with me" by listing their uid.
- Codex reported **289 tests passed, 7 skipped** (the private golden test skips in that checkout), plus lint, typecheck, format, and both builds. **Nobody independent has re-run that yet.** That is your first job.

## Your first job: verify Stage 6b, then ask the user

Do this before any new feature. Do not merge yet.

1. In `/Users/danieldai/bbc-log-prebuild`: `npm test`, `npm run lint`, `npm run typecheck`, `npm run format:check`, `npm run build`, and `VITE_DEMO=false npm run build`. Confirm the golden numbers in tests were not weakened (`git diff d1ba905..HEAD -- '*.test.ts' '*.test.tsx'` is a starting point; Stage 6/6b intentionally changed Google and `viewerEmails` tests).
2. Read `firestore.rules` against every builder in `src/lib/writes`, `src/lib/splits` (`saveOrderOps`), `src/lib/settle`, `src/lib/access`, and settings builders. Confirm every client write is allowed and that a non-owner cannot write orders, bags, or someone else's user doc. Confirm invite transitions cannot skip `claimed` → `approved`.
3. Dry-run the merge in a throwaway clone (`/tmp`), not in the real checkouts. Symlink `node_modules` or `npm install`. Delete the clone after.
4. Browser-test **demo mode** (`VITE_DEMO` unset or `true`) on port 5180: invite → claim (second simulated user if the UI allows; otherwise walk as far as demo mode can) → approve → shared order is read-only → revoke. Also: create account screen has no Google button; forgot-password copy does not reveal whether an email exists.
5. Report to the user with pass/fail and screenshots. **Ask before merging `codex/stage-6b` into `master`.** Merge with `--no-ff`. After merging, `npm install` on master. Copy `.env.local` from the main checkout if you test Firebase mode from master (see below). Do not commit it.

## Firebase (the user already created the project)

- Project id: **`bbc-splits`**. Auth domain: `bbc-splits.firebaseapp.com`.
- Web config is in **`/Users/danieldai/bbc-log/.env.local`** (gitignored, `VITE_DEMO=false`). It was accidentally pasted into `.env.example` on master; that tracked file has been restored. Do not put the config back into `.env.example`.
- The key is a client API key (it ships in the browser bundle). Still: do not commit it, and remind the user to restrict it by HTTP referrer (`http://localhost:*` for now).
- Console steps the **user** still may need to do, from `CODEX-STAGE-6B.RESULT.md`. You guide; they click:
  1. Authentication → Sign-in method: enable Email/Password, disable Google.
  2. Keep email enumeration protection on.
  3. Firestore → Rules: paste `firestore.rules` from `codex/stage-6b` and Publish.
  4. Delete or re-save any test orders that still use `viewerEmails` (Stage 6 shape). Stage 6b uses `viewerUids`.
- Do not run the app against production Firestore until the user says the rules are published. A rules mismatch will show the write-error banner.

## What is left after Stage 6b merges

From `PLAN.md` Stage 7, not built yet:

- **Dashboard** on the Stats tab: stock on hand split into shelf and frozen, spend per month, both averages (all purchase months, and a rolling window of `rollingMonths` including the current month), spend by roaster and by seller, $/g trend, oldest open bags, open balances.
- The golden dashboard proof is in PLAN.md Stage 7 (top roaster TPC, $161.57, using the private fixture).
- PWA / installable app was deferred from Stage 0 to this stage. Still no deploy.
- The Bing Bong redesign stays parked. If the user adopts it later, rebase `design/bingbong` onto the latest master and restyle screens added since (Balances, Payments, planner, sign-in, People invites). They said the banana logo can be used; they can license it.

Known small issues to fold into the Stage 7 Codex spec, not to fix ad hoc unless the user asks:

- Keyboard focus can leave the Appearance control when it is disabled during save (Stage 5 review). Confirm Stage 6b's "don't disable while pending" fix is actually present; the review predates 6b.
- Saving one planned order from two duplicated tabs can overwrite it.
- A saved Light/Dark choice can flash the system theme before React loads. Stage 6 was supposed to add an inline script plus `localStorage['bbc-log-theme']`. Confirm it landed.
- Planner rows and the order editor: roaster is required before save.

## How to run and check

```sh
cd /Users/danieldai/bbc-log-prebuild   # or master, after the merge
npm test                              # TZ is set by the npm script
npm run lint && npm run typecheck && npm run format:check
npm run build && VITE_DEMO=false npm run build
npm run dev -- --port 5180 --strictPort
```

Stop the dev server by PID (`lsof -ti tcp:5180`). Do not leave one running. Demo data is `localStorage['bbc-log-demo']`.

## Docs map

- `AGENTS.md` — rules for every agent.
- `PLAN.md` — product decisions, data model, per-stage proof numbers.
- `HANDOFF.md` — decision log and progress table. Append a row when you finish something.
- `docs/DESIGN.md` — Solid Glass. Current look, not the parked redesign.
- `docs/design/BINGBONG.md` — only in the design worktree.
- `docs/handoffs/CODEX-STAGE-*.md` and `*.RESULT.md` — in the **prebuild** worktree (they merge in with Stage 6b). Specs Codex already executed.

## Suggested first message back to the user

After you have read this and run the Stage 6b checks: a short status (tests, rules, anything that failed), then one question: merge `codex/stage-6b` into `master` or not. Do not start Stage 7 in the same breath.
