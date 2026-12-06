# Stage 6 result

- `f0aee95` fix: polish appearance and order planning
- `19f28aa` chore: add lazy Firebase initialization
- `27c9db0` feat: add Firestore repository and write error reporting
- `24b374d` feat: snapshot order participants and use signed-in account IDs
- `d1c7271` feat: sign in with Google and show the active account
- `37e3a79` feat: define Firestore rules and client order access checks
- `e382d17` feat: show shared orders and read-only partner balances
- Final commit (`HEAD`) docs: record Stage 6 verification and Firebase setup

**Verification** — 265 passed, 7 skipped (baseline 241 passed, 7 skipped). Lint, typecheck, format, and format check passed. Both `npm run build` and `VITE_DEMO=false npm run build` passed with blank Firebase configuration. Chrome demo at 390px loaded no Firebase modules and showed about 29px of left inset for System. The shared $80 order showed two $40 shares and “You pay Daniel $40.00” with read-only controls.

**Environment** — In `.env.local`, set `VITE_DEMO=false`, `VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_AUTH_DOMAIN`, and `VITE_FIREBASE_PROJECT_ID`. Copy `VITE_FIREBASE_APP_ID`, `VITE_FIREBASE_STORAGE_BUCKET`, and `VITE_FIREBASE_MESSAGING_SENDER_ID` from the Web config when supplied. Optional App Check uses `VITE_APPCHECK_SITE_KEY`, requires the app ID, and supports `VITE_APPCHECK_DEBUG_TOKEN` in development. `VITE_USE_EMULATOR=true` is optional for local emulators only.

**Firebase console checklist**

1. In Project settings → General, register or select the Web app and copy its config.
2. In Authentication → Sign-in method, enable Google. In Authentication → Settings → Authorized domains, add the app host and any local development host you use.
3. In Firestore Database, create the default database in production mode.
4. In Firestore → Rules, paste `firestore.rules` and click **Publish** by hand.

**Deviations and verification limits** — No fixed proof changed. The Stage 6 handoff supersedes the emulator-test sketch in `PLAN.md`. Production rules were reviewed against the write builders and were not executed against an emulator or live project. Private writes are limited to settings, bags, and month logs. Inventory imports require a server-confirmed read because cache results may be partial. Shared orders missing a matching people snapshot are readable but excluded from partner balances. Firebase 13 warns below Node 24.12; local checks passed on Node 24.5. The existing CI Node 22 setting is outside the authorized paths.
