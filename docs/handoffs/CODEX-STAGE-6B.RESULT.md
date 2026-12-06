# Stage 6B result

- `a99616b` fix: address Stage 6 rules and cache review
- `badeb2c` feat: model ledger viewers by account UID
- `a4d342a` feat: build atomic partner access changes
- `ff969e5` feat: enforce UID access and invite transitions in Firestore
- `77cd461` feat: use email and password for account access
- `f855d53` feat: manage and join owner-approved ledger access
- Final commit (`HEAD`) docs: record Stage 6B verification and Firebase setup

**Verification** — 289 passed, 7 skipped (baseline 265 passed, 7 skipped). Tests, lint, typecheck, format, and format check passed before each commit. Both `npm run build` and `VITE_DEMO=false npm run build` passed. The Firebase-mode build compiled without project credentials.

## Firebase console checklist

1. In Security → Authentication → Sign-in method, enable Email/Password and disable Google. [Firebase Authentication](https://firebase.google.com/docs/auth/web/password-auth)
2. In Authentication → Settings → User actions, keep email enumeration protection on. Optionally set a password policy in Authentication → Settings. [Authentication settings](https://firebase.google.com/docs/auth/web/password-auth#recommended_enable_email_enumeration_protection)
3. In Databases & Storage → Firestore → Rules, paste the updated `firestore.rules` and click Publish by hand. [Firestore rules](https://firebase.google.com/docs/firestore/security/get-started)
4. Delete test orders that still have `viewerEmails`, or re-save them from the updated app.

**Decisions and limits** — Work was committed in a standalone clone. Each UID can be linked to one person per ledger. Invite decisions preserve the claimant UID and email, and reopening clears both. A sign-out blocked by another tab keeps the account signed in until cache clearing succeeds. Rules were checked against the builders and unit guards, with no emulator or live-project verification.

**Spec note** — Firestore order reads check `viewerUids` as specified. The approved-invite filter applies in the app, including direct order links. The server query by UID can return orders that the app hides.
