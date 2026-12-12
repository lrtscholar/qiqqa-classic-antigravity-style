# Judge J2r11 · Z2 library model

Reviewed `de4fb55cb0062fe88adaee9cffc1ea2f985f059f`, including collection concurrency commit `5f2cdbaa`.

| Category | Score |
|---|---:|
| A Correctness | 9.6 |
| B Parity | 9.5 |
| C Guardrails and security | 9.7 |
| D Data safety and sync | 9.6 |
| E UX and accessibility | 9.6 |
| F Code quality and tests | 9.6 |

**Pass.** Zero blockers, majors, or new scoped findings.

The local mutation helper reads and validates the latest saved model inside one Web Lock per storage key. It applies the mutation and saves it before publishing the result. A rejected stale Restore refreshes the Trash view from saved state. Permanent deletion and Empty trash derive their targets from the persisted trash state, retain surviving descendants and their memberships, and leave unrelated collections intact. See `apps/desktop/src/library_collections.ts:165`, `:464`, `:485`, and `:511`, and `apps/desktop/src/library_trash_ui.ts:87`. The browser paper cleanup still uses this same helper for membership and relation changes at `apps/desktop/src/main_library_model.ts:135`. Environments without Web Locks re-read saved state immediately before the synchronous edit and lack the platform’s inter-tab serialization guarantee.

**Verification.** I ran an independent two-tab test with system Chrome 158 against the production bundle using an isolated loopback port and a fresh browser context. I confirmed Web Locks were available. Stale Restore could not bring back a permanently deleted collection. Manual purge and Empty trash preserved a collection restored in the other tab and both unrelated collections it had created. Both simultaneous creates persisted in both tabs and after reload. Chrome reported zero page errors. All 46 focused Node 22 checks passed, including storage failure, stale-state edits, membership and relation preservation, interchange, HTML safety, and Vite layering. All 19 focused Rust collection tests passed. The reviewed diff passed the whitespace check.
