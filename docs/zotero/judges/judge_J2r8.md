# Judge J2r8 · Z2 library model

Reviewed `470ce733c2fc9dc2fb993f13a2c22b3b47f134ee`. The native re-import now reports retired collections as skipped and leaves their papers available. The browser purge checks for a prior restore in its IndexedDB transaction, keeps primary data on failure, and offers a retry after a secondary cleanup error.

| Category | Score |
|---|---:|
| A Correctness | 9.3 |
| B Parity | 9.5 |
| C Guardrails and security | 9.6 |
| D Data safety and sync | 9.2 |
| E UX and accessibility | 9.3 |
| F Code quality and tests | 9.4 |

**Fail.** Zero blockers, one major and one minor finding.

1. **Major · A tab can restore a permanently deleted paper without its PDF.** The browser checks and removes the record and PDF in one transaction, but the transaction leaves no permanent deletion marker (`apps/desktop/src/browser_library_store.ts:115–139`). The restore path waits only for writes in its own tab, puts its stale in-memory record back through the ordinary save, and announces success (`apps/desktop/src/main_library_model.ts:92–109`). Ordinary saves unconditionally write known records (`apps/desktop/src/browser_library_store.ts:90–110`). In Chrome with delivery of the primary tab’s broadcast held in the secondary tab, the stored state changed from a trashed record with a PDF, to neither after permanent deletion, to a live record without a PDF after the secondary tab clicked Restore. The existing regression covers the opposite order, where restore commits first. Record permanent deletion in IndexedDB and make stale restore and ordinary saves honor it. Report a failed restore without publishing it in memory. Cover both commit orders with two-tab tests.

2. **Minor · The cleanup retry can disappear before the tab closes.** The retry only lives in the status toast (`apps/desktop/src/main_library_model.ts:113–132`). The next toast replaces its DOM button and callback (`apps/desktop/src/app_state.ts:450–474`). This is narrower than the ledger’s description of retry while the tab is open. Keep pending cleanup reachable in Trash, or describe the immediate one-time retry and its limit accurately.

**Verification.** All 48 focused Node tests, seven native Zotero import tests, and 11 native collection tests passed. The normal two-tab Chrome UI probe confirmed the record and PDF states from IndexedDB at each step. The round-8 diff passed the whitespace check. Full persona CI was outside this review.
