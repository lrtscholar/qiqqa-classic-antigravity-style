# Research Studio Papers · Independent review, round 7

| Category | Score / 10 |
| --- | ---: |
| A Correctness | 8.8 |
| B Lane promises | 9.2 |
| C Guardrails and security | 9.7 |
| D Data safety and sync | 7.8 |
| E Usability and accessibility | 9.1 |
| F Code quality and tests | 9.3 |

**Fail. One blocker and two major findings.** Every category must reach 9.5 with zero blockers. I reviewed `42b5109` against `58e3b46`. Paths below are relative to `apps/desktop/src/`.

1. **Blocker — Changing the primary PDF after a reload permanently removes the old file from browser storage.** I imported a reference and added two distinct PDFs through the Attachments panel. I compared both stored files byte for byte before and after restoring a unified backup in place. Both survived the restore. Before opening Reader, I chose **Set as primary file** on the supplement. Folio reported that the previous file was kept. After reload the primary matched the supplement, and the attachment metadata and file stores were both empty. An ordinary reload instead of restore reproduced the loss. This defect predates the branch and affects the reviewed attachment workflow.

   `attachments_core.ts:387–403` copies only an already loaded `localPdfBytes`. The save replaces the old PDF under the same ID (`browser_library_store.ts:298–301`), then the promoted attachment is deleted. `attachments_ui.ts:213–220` promises preservation. Read the committed primary even when the Reader has never opened it. Verify its version and save a durable copy before replacement. Stop if the read or preservation fails. Test cold promotion after both reload and restore, checking both byte arrays.

2. **Major — Papers can open the previous PDF after another tab successfully changes the primary.** I added both files in A. B opened the first PDF, then promoted the supplement. I confirmed that the new primary and previous file both matched their expected bytes. A received the new filename. Its first Papers → Open reader still displayed the original text. After reload it displayed the supplement. I also reproduced this with an already visited Reader.

   `browser_library_store.ts:88–90,165–170` retains cached bytes for identical rows or matching hashes, including two absent hashes. Promotion sets no new content identifier (`attachments_core.ts:399–402`). Reader skips storage when bytes are cached (`qiqqa_reader.ts:66–77`). Persist a new file revision atomically with each primary write, compare it on save, and invalidate stale Reader data on refresh. Test a two-tab swap with equal-length, different PDF content.

3. **Major — A refreshed peer cannot save edits to a restored note.** A saved Beta’s note. B restored an unmodified Alpha backup into that same catalog. A showed Alpha and its correct note. Editing Personal review comments and pressing Tab failed twice with “This window has an older copy.” The saved comment remained unchanged. The draft stayed visible, reload protection remained active and exporting was blocked.

   Restore replaces the details in local storage (`studio_vault.ts:476–489`) and announces the catalog (`main_bundles.ts:241–260`). It leaves the earlier writer receipt unchanged. The next save (`browser_library.ts:388–400`) repeatedly rejects the restored details against that receipt (`local_revision_lock.ts:46–57,83–90`). Coordinate restore with the destination’s details writer and publish a matching receipt on success, accounting for rollback. Extend the peer test through a saved edit and reload.

## Resolved findings and verification

**Round 6 passed.** A second tab re-exported both papers and notes after restore, including with notifications and Web Locks disabled. A third profile recovered both from that download alone. The committed snapshot and second comparison in `87c22c6` rejected changes to primary metadata or notes during hashing. Damaged rows and queued edits blocked downloads.

**Round 5 passed.** I verified catalog collisions, confirmation-time changes, isolated recovery, rollback, pending additions and removals while editing evidence, modal focus, and copying and discarding a deleted paper’s draft.

All 118 targeted Node tests passed. I ran 43 passing cases and five failing reproductions serially in disposable Chrome contexts against the production preview on port 45712. Coverage included search, ranking, comparison, keyboard removal, narrow layouts, matrix provenance, cold EPUB retry, trash cleanup and reference-only PDF recovery. Desktop checks used a simulated Tauri bridge. I did not run an installed executable or the full suite.
