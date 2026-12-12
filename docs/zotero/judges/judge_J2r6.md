# Judge J2r6 · Z2 library model

Reviewed `3a1a04450d81bf8e34b510f05d74aad513207993`. The round-5 probes now pass. A confirmed purge blocks late collection creation, restoration and membership while keeping papers. Retention keeps younger children and their membership. Failed browser collection writes preserve visible and persisted state. Quoted parentheses preserve subsequent BibTeX fields and entries.

| Category | Score |
|---|---:|
| A Correctness | 8.6 |
| B Parity | 9.5 |
| C Guardrails and security | 9.6 |
| D Data safety and sync | 9.0 |
| E UX and accessibility | 9.4 |
| F Code quality and tests | 9.3 |

**Fail.** One blocker, one major, two minor findings.

1. **Blocker · Zotero imports containing collections roll back.** The normal import opens a transaction and records the collection upserts inside it (`crates/folio-app/src/engine_io_sync.rs:273`, `:353`). Each upsert now tries to open a second `BEGIN IMMEDIATE` on the same connection (`crates/folio-store/src/collections.rs:37–42`). Four existing import tests failed with “cannot start a transaction within a transaction.” Reuse an already-open transaction and retain an immediate transaction for standalone calls, or use a savepoint compatible with both paths. Rerun the full Zotero import test module.

2. **Major · An op-log write error can make a permanent collection deletion impossible to retry.** The purge path uses `append_ops` (`crates/folio-app/src/engine_desktop_collections.rs:331`), which writes SQLite first and appends the log second (`crates/folio-app/src/lib.rs:356–364`). By the time the log write fails, the standalone purge has already committed the tombstone and deleted the row and memberships (`crates/folio-store/src/collections.rs:455–486`). The UI reports failure, the collection is locally gone, and the next attempt finds no row to purge. Use an outer store transaction and the existing append/commit rollback behavior in `crates/folio-app/src/engine_io_sync.rs:310`. Add a failure-injection test proving the collection and its membership remain available for retry.

3. **Minor · Browser Empty trash can replace a persistence error with a removal summary.** When collection-state cleanup for a paper fails, `purgeDocs` returns 0 (`apps/desktop/src/main_library_model.ts:123`). A successful collection-cleanup step, even with zero collections, then prompts the manual flow to replace the storage error with “Removed 0 papers and 0 collections” (`:153–155`). Return a distinct failed result from the paper step and retain the failure or report partial success explicitly.

4. **Minor · The permanent-delete confirmation overstates which collections it removes.** The confirmation promises to remove all subcollections (`apps/desktop/src/library_trash_ui.ts:95`), although desktop and browser now correctly keep live descendants (`crates/folio-app/src/engine_desktop_collections.rs:318–327`, `apps/desktop/src/library_collections.ts:413–417`). Describe the scope as “the collection and its trashed subcollections.”

**Verification.** Ran 43 focused Node tests and 22 Rust collection tests. All passed. Ran six native Zotero import tests, with two passing and four failing on the nested transaction. The op-log failure and browser status findings follow from the committed write order and the callers shown above.
