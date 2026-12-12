# Clipboard Stack recovery for 2.1

Base `51ef470`, the commit used for v2.1.0-rc.1. This release fix is independent of Research Studio.

## Reproduction and scope

The first test in `apps/desktop/e2e/clipboard_candidate.spec.ts` failed on the candidate in a disposable Chrome profile on Windows. One window pinned a passage and saved a note. A second window which had previously opened an empty stack could overwrite both when it received a new copy. The first window saw only the second copy on reload. No production library was involved. This demonstrates a shared storage problem in the frontend. A native two-window reproduction remains unverified.

## Coverage

| Work | State | Files in apps/desktop/src |
| --- | --- | --- |
| Preserve other writers' changes, recheck capacity and pins, keep conflicting drafts, reject stale deletes, undo without replacing later edits | Implemented | `clip_stack_core.ts`, `clip_stack_merge.ts`, `clip_stack_store.ts`, `clip_stack_view.ts`, `clip_stack_list.ts`, `clip_stack_picker.ts` |
| Acknowledge a cancelable capture only after a complete device-local save. Keep pending copies across interruptions. Let the reader choose retry or confirm discard. Offer the sender its fallback on refusal. | Implemented | `main_clip_stack.ts`, `clip_stack_store.ts`, `local_store.ts`, `native_close.ts`, `styles/clip_stack.css` |
| Keep distinct annotations, crops, pages and libraries separate. Preserve comments beyond 2,000 characters. Decline an unsupported or oversized image. | Implemented | `main_clip_stack.ts`, `clip_stack_core.ts` |
| Serialize backup restores with the clip writer and reject conflicts | Implemented | `clip_stack_restore.ts`, `local_revision_lock.ts`, `studio_vault.ts`, `studio_vault_backups.ts` |

The same-origin writer uses an IndexedDB transaction and Web Locks where supported. The database stores a digest with timing metadata. Each pending excerpt uses its own `folio_clip_pending/` key outside backup and sync. Only the saved stack belongs to the Vault. Someone with access to the local browser profile can read the local stack and pending copies. The recovery queue cannot reconstruct data already overwritten before this change.

## Verification

- `tests/unit/clip_stack_merge.test.ts` covers conflict handling, undo, distinct annotations, restore receipts and backup exclusion.
- `e2e/clipboard_candidate.spec.ts`, `e2e/clipboard_conflicts.spec.ts` and `e2e/clipboard.spec.ts` passed 24/24 with the novice and low-vision profiles in local Chrome. The tests cover shared copies, missing browser events and locks, closing while a lock is held, storage refusal, undo, selection, rich annotations, keyboard recovery and discard. System clipboard assertions normalize Windows line endings.
- TypeScript, Vite production build and npm licenses passed. The production shell core was 448.62 kB. No dependencies, Rust, tags or versions changed.
- Concurrent local runs hit existing Journal Radar performance limits during parallel builds. The original timing thresholds are unchanged.
- All 913 unit tests passed with one Node 22 test worker. The Journal Radar 95th percentile was 4.5 ms. Longest slice was 6.6 ms. First keystrokes after opening and syncing took 0.035 ms and 0.032 ms.
- A fresh independent review and the full CI matrix are required before release approval.
