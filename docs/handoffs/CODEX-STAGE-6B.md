# Handoff: Stage 6b, email sign-in, owner-approved partner access, rules update

You are an external builder (Codex). This document is your complete spec. The orchestrator verifies and merges; the user checks in at the end of the stage.

## Why this stage exists (user decisions, 2026-12-05)

- **Email and password sign-in only.** Remove Google sign-in completely.
- **Anyone can sign up.** No email verification for anyone. Include "Forgot password".
- **Partners need the owner's approval** before they can see anything. Because emails aren't verified, **partner access must not depend on email addresses at all.** It is granted to approved **account ids (uids)** through invite codes that the owner approves.
- Also fix the Stage 6 review findings below.

## Where you work

- **Checkout:** `/Users/danieldai/bbc-log-prebuild`, branch **`codex/stage-6b`**. It's branched from `codex/stage-6` at `d83d76f`, and your Stage 6 work is not yet merged to master.
- **Hard limits:**
  - **Never** touch `/Users/danieldai/bbc-log` or `/Users/danieldai/bbc-log-design`.
  - **Never** switch branches, rebase, merge, or push.
  - **Never** run `firebase deploy`, `firebase login`, or any command that changes a Firebase or Google project.
  - **Never** commit `.env.local` or keys. A gitignored `.env.local` may exist in this checkout; leave it alone and don't print it.
- **Authorized contract changes:**
  - `src/types.ts`: only the changes in Part B.
  - `src/data/repo.ts`: no changes needed.
  - Pre-existing tests that reference `viewerEmails` or Google sign-in may be updated to the new model. **Every other expectation stays unchanged.**
- **Paths you may edit:**
  - `src/types.ts`, `src/lib/**`, `src/data/**`, `src/auth/**`, `src/hooks/**`, `src/views/**`
  - `src/components/**` (no token changes)
  - `src/App.tsx`, `src/main.tsx`, `src/firebase.ts`
  - `firestore.rules`, `.github/workflows/ci.yml` (only the Node version), `.env.example`
  - `docs/handoffs/CODEX-STAGE-6B.RESULT.md`
- **Before every commit:** `npm test`, `npm run lint`, `npm run typecheck`, `npm run format`, `npm run format:check`.
- **Before the final commit:** `npm run build` and `VITE_DEMO=false npm run build`.
- **Commits:** Conventional Commits, one logical change each.
- **If you run low on time or context:** commit the completed green step and report the next step. Never leave uncommitted work.
- **If a requirement is impossible:** stop and explain it in the RESULT file.

Ground rules are unchanged:
- One batch per user action, built by a pure builder.
- `src/lib` stays pure.
- No `undefined` in ops.
- Firebase code loads only through dynamic `import()`, and the `noFirebaseInDemo` test stays green.
- Solid Glass: no translucency.
- Labels on every control.

## Part A: Stage 6 review fixes

1. **Order read of a missing doc.** Rules: `allow read: if resource == null || isOwner(resource.data.ownerUid) || isApprovedViewer();`. Without this, opening a just-saved order can be denied before the server has the write.
2. **Ids match document ids.** Rules require `d.id == id` for orders and `d.id == bagId` for bags. The app already writes it; confirm in the write table.
3. **Clear local data on sign-out.** Sign-out terminates Firestore, clears its IndexedDB persistence (`clearIndexedDbPersistence`), then reloads, so the next account never sees the previous account's cached data.
4. **CI Node version.** `.github/workflows/ci.yml` uses `node-version: 24`, because Firebase 13 needs Node 24.12 or newer. Only change the version.

## Part B: owner-approved partner access (replaces email-based access)

### Data model (authorized `src/types.ts` changes)

- `Person` gets `uid?: string`, the approved partner account linked to this person.
- `Order.viewerEmails` is **replaced** by `viewerUids: string[]`.
  - `saveOrderOps` sets `viewerUids` to the `uid`s of the order's participants that have one, excluding the owner.
  - The `Order.people` snapshot gains `uid?: string`.
  - Legacy docs may still carry `viewerEmails`. Readers ignore it, and a re-save (`set` without merge) drops it.
- New `Invite` type, stored at top-level `invites/{code}`:

```ts
export type InviteStatus = 'open' | 'claimed' | 'approved' | 'rejected' | 'revoked';
export interface Invite {
  code: string;            // same as doc id
  ownerUid: string;
  ownerName: string;       // owner's display name for the partner to see
  personId: string;        // the owner's Person this invite is for
  personName: string;
  status: InviteStatus;
  createdAt: string;       // ISO
  claimedUid?: string;
  claimedEmail?: string;   // display only; never used for access
  v: 1;
}
```

### Pure logic

**`src/lib/access`** holds pure builders and guards that mirror the rules:
- **Codes:** `newInviteCode(random: () => number)` returns 12 characters of Crockford base32, grouped `XXXX-XXXX-XXXX` for display. The doc id is the code without dashes, uppercase. `normalizeCode(input)` strips spaces and dashes, uppercases, and maps O to 0 and I/L to 1.
- **`createInviteOps(ownerUid, ownerName, person, code, nowIso)`:** one `set` on `invites/{code}` with `status: 'open'`. Rejects if the person already has `uid`.
- **`claimInviteOps(invite, me: { uid, email })`:** one `update` setting `status: 'claimed'`, `claimedUid`, and `claimedEmail` (lowercased). Rejects with `AccessError` if the status isn't `open` or if `me.uid === invite.ownerUid`.
- **`approveInviteOps(ownerUid, invite, settings, orders)`:** **one batch**.
  - Sets the invite status to `'approved'`.
  - Does a `set` (merge) on `users/{ownerUid}` with `people` where the matching person has `uid: claimedUid`.
  - For **every** owner order whose `participants` include that person, does an `update` with `viewerUids: arrayUnion(claimedUid)` and `['people.' + personId + '.uid']: claimedUid`.
  - Rejects if the status isn't `claimed`, or if the batch would exceed 500 ops.
- **`rejectInviteOps(invite)`:** one `update` setting the status to `'rejected'`.
- **`reopenInviteOps(invite)`:** clears the claim fields and sets the status to `'open'`, for when the wrong person claimed the invite.
- **`revokeAccessOps(ownerUid, person, settings, orders, invite?)`:** one batch.
  - Removes `uid` from the person.
  - Does `arrayRemove(uid)` on every order that has it.
  - Sets the invite status to `'revoked'` if an invite is given.
- **`canReadOrder(order, viewerUid)`:** true for the owner, or when `viewerUids` includes `viewerUid`. Email is no longer involved.
- **`viewerPersonId(order, viewerUid)`:** the person whose `order.people[id].uid` matches.
- **Invite rule guards:** `canClaim(invite, uid)` and `canOwnerUpdate(before, after, uid)` mirror the invite rules below. Unit-test them as the spec of the rules.

### Rules (`firestore.rules`)

Update the write table comment at the top to list every write, including invites.

- **`orders/{id}`:**
  - **read:** `resource == null`, the owner, or `request.auth.uid in resource.data.viewerUids`.
  - **create, update, delete:** as in Stage 6, keyed by `ownerUid`, plus `d.id == id`.
  - **Allow-list:** `viewerUids` replaces `viewerEmails` (a list of at most 20 strings). Allow legacy `viewerEmails` to be absent or present.
- **`invites/{code}`:**
  - **get:** any signed-in user. Codes are secret and unguessable enough, and approval is the real gate.
  - **list:**
    - the owner, using the query `where('ownerUid','==',uid)`, or
    - the claimer, using `where('claimedUid','==',uid)`.
  - **create:** signed in, with `ownerUid == request.auth.uid`, `status == 'open'`, no claim fields, `code == code` (the doc id), and a key allow-list.
  - **update by a non-owner (claim):**
    - the old status is `'open'`,
    - only `status`, `claimedUid` and `claimedEmail` change (`diff().affectedKeys().hasOnly`),
    - the new status is `'claimed'`, and `claimedUid == request.auth.uid`,
    - and the claimer isn't the owner.
  - **update by the owner:** `ownerUid` is unchanged, and the status moves only along these transitions:
    - `claimed` to `approved`
    - `claimed` to `rejected`
    - `claimed`, `rejected` or `revoked` to `open` (which clears the claim fields)
    - `approved` to `revoked`
  - **delete:** the owner.
- **Everything else** is as in Stage 6. Deny by default.

### Screens

1. **Sign-in screen (`AuthGate`), Solid Glass:**
   - Email and password fields, with a **Sign in / Create account** toggle and a "Forgot password?" link.
   - **Reset:** sends a password reset email. It always shows **"If an account exists for that email, we sent a reset link."**
   - **Errors:** human-readable for invalid credentials ("Email or password is incorrect"), email in use, weak password (6+ characters), too many attempts, and offline. Sign-in errors stay generic, so they don't reveal whether an account exists.
   - **Remove Google code.** Delete all Google sign-in code and tests, and replace the tests.
2. **People (owner):** each person (except Me) shows an access status.
   - **No access:** an **Invite** button. It creates an invite, then shows the code in large text with **Copy** and a share sheet (`navigator.share` when available). The share text is "Join my BBC Log: sign up at {app URL}, then enter code XXXX-XXXX-XXXX".
   - **Invited:** shows the code again, plus Cancel (delete).
   - **Claimed by {claimedEmail}:** **Approve** or **Reject**. Approve shows a confirm: "Give {email} read access to {N} orders for {person}?".
   - **Approved:** shows the email and a **Revoke access** button with a confirm.
3. **Join flow (partner):**
   - Settings has a **"Join a shared ledger"** row with a code input. Entering a code reads the invite, shows "From {ownerName}, as {personName}", then **Join**, which commits `claimInviteOps`.
   - The row then shows the status **"Waiting for {ownerName} to approve"**, which becomes "Approved" or "Not approved".
   - A brand-new account with no data and no invites sees a gentle prompt on the Shelf: "Joining someone's ledger? Enter an invite code in Settings."
4. **Shared with me:**
   - Partners subscribe to `orders` with `where('viewerUids','array-contains', uid)`.
   - The client also only shows orders whose `ownerUid` matches one of the viewer's **approved** invites. It lists `invites` with `where('claimedUid','==',uid)`.
   - This stops spam orders from strangers who simply list your uid. Everything stays read-only, as in Stage 6.
5. **Settings > Account** shows the email, "Change password" (sends a reset email), and "Sign out" (clears local data, per A.3).

## Proof (fixed; unit tests plus jsdom against the memory repo)

**Invite codes:**
- `newInviteCode` with a seeded random source gives 12 Crockford characters, displayed as `XXXX-XXXX-XXXX`.
- `normalizeCode(' abcd-efgh-ijkl ')` = `'ABCDEFGH1JK1'` (I and L map to 1).

**Approving and revoking.** The owner has People Me, B and C. B is on orders O1 and O2; C is only on O2.
- `approveInviteOps` for B's claimed invite (`claimedUid 'uid-b'`) gives **exactly 4 ops**:
  - the invite update,
  - the settings set,
  - an O1 update,
  - an O2 update.
- After applying them:
  - O1 and O2 `viewerUids` contain `'uid-b'`, and their `people.<B>.uid` is `'uid-b'`.
  - Settings shows B with `uid 'uid-b'`.
- `revokeAccessOps` for B gives **4 ops**, after which neither order contains `'uid-b'`.

**Rule guards:**
- `claimInviteOps` on an `approved` invite throws `AccessError`. The owner claiming their own invite also throws.
- `canClaim`: true for an `open` invite, false for any other status.
- `canOwnerUpdate`:
  - true for `claimed` to `approved` by the owner,
  - false for the same transition by a non-owner,
  - false for `open` to `approved`,
  - false when `ownerUid` changes.

**Reading orders:**
- `canReadOrder` is true for the owner and for a listed uid. It's false for an unlisted uid, even when that viewer's email matches a person's email.
- `saveOrderOps` for an order with B (`uid 'uid-b'`) and C (no uid) writes `viewerUids: ['uid-b']` and no `viewerEmails` key.

**Partner view** (demo user uid `'demo'`):
- A shared order owned by `'owner-1'` lists `viewerUids ['demo']`, with an approved invite (`claimedUid 'demo'`, `ownerUid 'owner-1'`, `ownerName 'Daniel'`). It's an $80.00 item split 50/50, and Daniel paid the seller $80.00.
  - It appears under "Shared with me".
  - Balances shows **"You pay Daniel $40.00"**.
- A second order from `'stranger'` that also lists `'demo'`, with no approved invite, does **not** appear.

**People screen** (jsdom):
- Invite, then simulate a claim (write the invite doc as claimed), then Approve and confirm. This is **one commit**, and the status shows "Approved".
- Revoke, then confirm, is one commit.

**Sign-in screen** (jsdom, with the auth backend mocked):
- Create account calls `createUserWithEmailAndPassword`.
- Sign in calls `signInWithEmailAndPassword`.
- Forgot password always shows the exact generic sentence.
- An invalid-credentials error shows "Email or password is incorrect".
- No Google button exists.

All Stage 6 proofs that don't involve email or Google stay green and unchanged.

## When done

Write and commit `docs/handoffs/CODEX-STAGE-6B.RESULT.md` (under 30 lines) with:
- Your commits.
- The test count. It was 265 passed and 7 skipped before you started.
- Build results.
- **Updated Firebase console steps for the user**, which are instructions only and must not be performed:
  - Enable Email/Password.
  - Disable Google.
  - Keep email enumeration protection on.
  - Optionally set a password policy.
  - Republish `firestore.rules` by hand.
  - Delete any test orders that still have `viewerEmails`, or re-save them.
- Deviations.
- Anything wrong in this spec.
