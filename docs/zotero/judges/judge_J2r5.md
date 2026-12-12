# Judge J2r5 · Z2 library model

Reviewed PR 50 at `baf088728feaa06f96b0f534e7e9ace5614fcc7b`. Round 4's stray less-than, unclosed tag, and cross-field case-protection cases are covered by the new TypeScript tests. The Rust diff resolves nested `@string` definitions and preserves required dependencies in source order. I traced the collection, membership, trash, import, and retraction paths against the gap matrix.

| Category | Score |
|---|---:|
| A Correctness | 9.1 |
| B Parity | 9.3 |
| C Guardrails and security | 9.6 |
| D Data safety and sync | 8.8 |
| E UX and accessibility | 9.4 |
| F Code quality and tests | 9.3 |

**Fail.** Zero blockers. Four major findings.

1. **Major · Permanently deleted collections can return after sync.** A collection purge only removes an already-trashed row and records no tombstone (`crates/folio-store/src/collections.rs:515`). Replay accepts and watermarks it even when that row has yet to arrive (`crates/folio-sync/src/oplog.rs:303`, `:335`, `:434`). If a receiver sees the purging device's log before the other device's create/trash log, the receiver ends with the old collection in its Trash. A receiver holding an older live row also skips the purge if its trash update arrives on a later pass. Record the purge clock, guard obsolete upserts and memberships, and make a newer explicit restore converge across batch orders. Test replay with separate logs delivered in both orders, including a restore and delayed membership.

2. **Major · Auto-empty can erase a collection before its retention period expires.** The desktop checks the age of the selected root, then sends purge ops for every descendant (`crates/folio-app/src/engine_desktop_collections.rs:479`, `:319`). The browser also checks the root's age before recursively deleting its subtree (`apps/desktop/src/main_library_model.ts:153`, `apps/desktop/src/library_collections.ts:408`). A browser probe with parent deletion time 2, child deletion time 3, and cutoff 3 removed both despite only the parent being eligible. The desktop stamps each descendant separately when trashing, so crossing the cutoff with children at a later timestamp is possible even on one machine. Check every trashed collection's age before deleting it. Preserve the younger child and its membership so it can still be restored. Test ages on both sides of the cutoff.

3. **Major · Quota failures report success and lose collection changes on reload.** The local collection backend mutates state before saving and ignores the save result, including when filing papers (`apps/desktop/src/library_collections.ts:126`, `:438`). The UI then replaces the save failure with an added confirmation (`apps/desktop/src/library_tree_ui.ts:659`). A probe with a storage write that throws returned count 1 and displayed the membership until reload, when it disappeared. Stage the new model and publish it after a successful write, or revert the failed mutation. Return the existing failure signal to callers and test storage failure followed by reload.

4. **Major · A valid parenthesized BibTeX entry silently loses metadata.** The shared desktop/browser import scanner treats a closing parenthesis inside a quoted field as the end of the entry (`apps/desktop/src/bib_formats.ts:200`). The probe `@book(k, title="A study of close parenthesis ) in sequence", year=2021)` imported only “A study of close parenthesis” and dropped the year. Track quoted values at their opening brace depth in the entry scanner and count delimiters only outside them. Cover a quoted closing parenthesis followed by fields and a second entry.

**Verification.** Ran 50 Node tests across CSL items, LaTeX, creator roles, library model, import error reporting, desktop calls, and Vite layering. All passed after dependencies were installed. The read-only Node probes reproduced findings 2–4. Finding 1 follows from the Rust replay and persistence paths. I did not run the Rust or persona suites for this judge.
