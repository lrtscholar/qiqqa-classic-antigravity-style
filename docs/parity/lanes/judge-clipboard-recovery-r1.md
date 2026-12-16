# Clipboard Stack recovery · independent Codex judge · round 1

**Fail** at `176be03` against `51ef470`. Every category must reach 9.5 with zero blockers. Source paths below are relative to `apps/desktop/src`.

| Category | Score / 10 |
| --- | ---: |
| A Correctness | 7.2 |
| B Parity | 7.5 |
| C Guardrails and security | 7.4 |
| D Data safety and sync | 5.5 |
| E UX and accessibility | 8.3 |
| F Code quality and tests | 8.4 |

1. **Blocker · rollback deletes an acknowledged peer copy.** `clip_stack_restore.ts:11,19`, `studio_vault.ts:382–385,401–405`, `studio_vault_core.ts:245–248`. Start two windows without a stack. In A use Ctrl+Alt+B to restore a bundle containing only `folio_word_doc_v8`. Delay mocked `save_studio_suite_snapshot`. In B dispatch a cancelable `folio:clip`, verify acceptance and wait for one saved row and zero pending. Reject A’s save. A says suites are unchanged. B now has zero saved and zero pending clips. The absent-to-absent case skips the lock. Reserve the clipboard writer through rollback even for absence, and undo only restore-owned changes. B’s clip must survive. Also reproduced through `studio_vault_backups.ts:85–87` with memory storage.

2. **Blocker · acknowledged annotations collapse.** `reader_side_panel.ts:328–345`, `main_clip_stack.ts:293–313`, `clip_stack_core.ts:233–239,275`. Send two cancelable quote events with identical text, note, `sourceDocId=doc-fsrs`, page 2, red then blue. Use `provenanceUrl=folio://doc/doc-fsrs?page=2&rect=0.1%2C0.2%2C0.3%2C0.1&ann=first`, then change top to 0.5 and ann to second. Both events were canceled. Neither pending row held the link. Only red survived. Persist validated annotation identity and rectangle through staging, parsing, deduplication and undo. Keep both sources independently reachable.

3. **Blocker · editing tags destroys note structure.** `clip_stack_list.ts:131,227–231`, `clip_stack_view.ts:282–287`. Capture a note containing two lines. Edit only Tags, then Ctrl+Enter. The single-line input joins the lines without a space and saves that change. Use a multiline field and preserve the original note exactly when untouched.

4. **Blocker · capture continues after opt-out.** `clip_stack_view.ts:375`, `clip_stack_store.ts:48–50,170–179`, `main_clip_stack.ts:242–249`. Hold Web Lock `folio-clip-stack`, focus Capture in-app copies, press Space to disable it, dispatch a bubbling copy event with plain text, then release. The checkbox snapped back on, the text was staged, and the final stack contained it with capture off. Apply opt-out immediately to both copy paths and show pending state. No recovery or history entry should be created.

5. **Blocker · startup can undo a saved capture.** `studio_vault_sync.ts:90,107–114`, `studio_vault.ts:166–185`. With a memory store, save the first clip, then hydrate a second sync instance from an older empty clipboard snapshot before the debounced vault flush. The saved count fell from one to zero. Reconcile against local changes under the same writer and preserve newer rows before applying a snapshot. Native host timing remains untested.

6. **Major · mixed-library misattribution.** `clip_stack_core.ts:651,767–769,871`, `clip_stack_view.ts:171`. Capture equal document IDs with different library IDs, authors and years. Select both and choose IEEE. Both point to [1] with only the first reference. Paper filter options also share a value. Use the library-aware paper key throughout filtering, citation grouping and export. Expect two references and independently selectable sources.

7. **Major · undo skips distinct pages.** `clip_stack_core.ts:473–476`. Edit text A to B on page 22, recapture A on page 34 of that document, then Undo. Page 22 stays B. Use the full compatible-capture comparison before suppressing reversal. Both pages should show A.

8. **Major · FIFO loses immediate pastes.** `clip_stack_view.ts:518–522`, `main_clip_stack.ts:338–348`. Hold the writer lock, start a queue, dispatch paste with the first copied value, then release. The index remains zero. Publish a usable queue before copying or buffer the paste through commit. Expect index one.

9. **Major · incomplete images suppress fallback.** `main_clip_stack.ts:275–278,291`, `clip_stack_core.ts:127–129`. Image events with an empty URL or `data:image/png;base64,@@@@@` were canceled and saved. Require a nonempty supported payload with valid encoding and matching file signature before acknowledgement.

**Checks.** 75/75 narrow unit tests. Disposable offline Chrome against production `59e97cb` (only tests changed afterward). Novice and low-vision profiles passed 17/18 selected cases. `../e2e/clipboard_candidate.spec.ts:76` timed out once after Retry, then passed 8/8 isolated repetitions. Cause unresolved. Peer edits, pin preservation, discard focus and busy-lock refusal passed. Used synthetic events, in-memory clipboard and mocked desktop save failure. Excluded three OS clipboard cases per profile. No native runtime, build or real library access. No new dependencies.
