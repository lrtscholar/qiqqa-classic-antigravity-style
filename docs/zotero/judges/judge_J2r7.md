# Judge J2r7 · Z2 library model

Reviewed commit fd121a500a46987660a9940c1bef14f6e70d5494. The round-6 transaction, retry, localStorage error and confirmation findings are addressed. Native Zotero import reuses its outer transaction. A failed collection purge log append rolls back the collection and membership, and a retry removes the collection while keeping its paper. The browser keeps the localStorage failure visible, and the confirmation now names trashed subcollections.

| Category | Score |
|---|---:|
| A Correctness | 9.3 |
| B Parity | 9.5 |
| C Guardrails and security | 9.6 |
| D Data safety and sync | 9.2 |
| E UX and accessibility | 9.3 |
| F Code quality and tests | 9.4 |

**Fail.** Zero blockers and two major findings.

1. **Major · Browser permanent deletion reports success after IndexedDB aborts.** The paper is taken from Trash, its attachment records are removed, and its local metadata is erased before the main document save. The user-visible result ignores the returned save status and posts “Deleted … permanently” (apps/desktop/src/main_library_model.ts:123–131). Empty trash likewise receives a positive removal count and posts its success summary (apps/desktop/src/main_library_model.ts:152–155). The save function explicitly reports a failed transaction (apps/desktop/src/browser_library.ts:146–180). In system Chrome, I aborted the actual IndexedDB paper-delete transaction and observed “Deleted 1 paper permanently.” Reloading returned the original paper to Trash. Preserve the trashed paper and its metadata until its document deletion commits, defer attachment and collection cleanup until that result is known, and report any cleanup failure separately. Cover the fault and reload in a browser regression.

2. **Major · Re-import reports a retired Zotero collection and its placements as imported.** The importer derives the same collection ID on every run, counts a missing row as newly created, and emits membership additions for it (crates/folio-import-zotero/src/import.rs:530, 582–608, 618–635). A permanent deletion removes the row and keeps its ID in a tombstone (crates/folio-store/src/collections.rs:482–495). The store ignores both attempted updates to that ID (crates/folio-store/src/collections.rs:53–60, 232–240). Re-import therefore reports a creation it did not perform and emits ineffective changes on every run for that collection. Check whether a deterministic import ID is retired before collecting the upsert and memberships. Report the collection as skipped because it was permanently deleted in Folio, and test re-importing it while a surviving paper remains accessible. This retains the established permanent-deletion semantics.

**Verification.** All six native Zotero import tests and 11 engine collection tests passed. All 67 targeted Node tests passed. I separately reproduced finding 1 with a rendered local browser build and traced finding 2 through native import and SQLite writes. Git diff whitespace check passed for the round-6 fix. Full persona CI was outside this review.
