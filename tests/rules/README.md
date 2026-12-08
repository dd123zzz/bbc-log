# Firestore rules verification

The user opted out of Firestore emulator tests. Stage 6 verifies `firestore.rules` by reviewing the write table against the app's builders and testing read eligibility with the pure unit tests in `src/lib/access/access.test.ts`. `ruleAllowsOrderRead` mirrors the order read rule (`isApprovedViewer`); `canReadOrder` is only a client listing filter. The memory-repo UI tests exercise the partner's read-only flow. These checks run with `npm test`.
