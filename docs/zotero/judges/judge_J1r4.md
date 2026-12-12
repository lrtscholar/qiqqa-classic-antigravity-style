# Judge J1r4: round 4 for Z1 (connector), Z3 (attachments, merge) and Z8 items 1–2

## Checks run

- Node: `browser_capture_*` (fix3 included), `attachments*`, `connector*`: **105/105 pass**.
- `cargo test -p folio-app`: `connector` 44 pass, `merg` 8 pass, `attachment` 13 pass.
- Own reproduction (`/tmp/j1r4/epub.test.ts`, repo untouched): `fileRelation` / `planDuplicateMerge` on two browser-build EPUB copies.
- Read: `library_merge_flow.ts`, `library_dupes_core.ts` (fileRelation, keepDifferentFiles), `library_dupes_ui.ts`, `main_library_actions.ts` (appMergeDeps), `main_shell_actions.ts:169-201`, `file_rename_on_edit.ts:54`, `job.js:97-152,224`, `background.js:102-190`, `content.js:71-72`, fix3 tests.

## Round-3 findings: status

| # | Status | Evidence |
|---|---|---|
| 1 Major: stored-not-loaded identical PDFs treated as different | **Fixed** | `fileRelation` returns `unknown` (`library_dupes_core.ts:112-118`); dialog awaits `ensureBrowserPdfBytes` for every copy before planning (`library_dupes_ui.ts:34-35`); `runDuplicateMerge` loads again and re-plans before `keepDifferentFiles` (`library_merge_flow.ts:74-82`). Test "two stored-only copies with the same bytes" checks annotations move, no attachment, save via persistDocMutation. A copy still unreadable fails in `keepDifferentFiles` and stays in the library (no loss). |
| 2 Minor: two refused records pause the batch | **Fixed** | `job.js:106-131`: settled record's 403s come off `throttles`, `refusedInRow` pauses at 3 with a per-record message; `siteAnswered`/`resume` reset it. Real-worker tests cover 2-in-a-row (done) and 3-in-a-row (paused, Resume continues). PDF-byte 403s map to `needs-click`, not throttle (`background.js:112`, `content.js:72`). |
| 3 Minor: plan used left-out copies | **Fixed** | `library_merge_flow.ts:98` recomputes from `mergedOthers` in both builds; tests for EPUB-left-out (browser) and failed Rust step (desktop). |
| 4 Minor: regex wiring test | **Fixed** (honestly scoped) | Merge is a DI flow; `savingWithRename` and `applyItemTypeEdit` seams are behaviour-tested. Only the one-line hook-ups are type-checked, as the ledger says. |

## Scores

| Cat | Score |
|---|---|
| A Correctness | 9.5 |
| B Parity | 9.5 |
| C Guardrails and security | 9.6 |
| D Data safety | 9.6 |
| E UX and accessibility | 9.5 |
| F Code quality and tests | 9.6 |

**Passing:** every category is at or above 9.5. No Blocker or Major findings remain.

## Findings

### Minor

1. **Browser build: two EPUB copies are labelled "PDF could not be read", and identical EPUBs cannot be merged.**
   - **Where:** `library_dupes_core.ts:112-118`, `library_dupes_ui.ts:77-82`, `keepDifferentFiles` at `:341-345`.
   - **What happens:** browser EPUBs have `epubChapters` but no hash and no `localPdfBytes`. The two copies have the same `doc_kind`, so `fileRelation` returns `unknown`.
   - **Reproduced:** `unknown`, with `uncheckedFileIds = ["b"]`.
   - **Effects:**
     - The dialog says "The PDF of @b could not be read from this browser's storage". This is wrong: it is an EPUB and nothing failed to read.
     - The merge then refuses the copy as "holds an EPUB". So the same EPUB imported twice can never be merged in the browser.
   - **Data loss:** none.
   - **Fix:**
     - Compare EPUBs by a stored content hash, or by chapter text length and hash. Return `same` when they match.
     - Otherwise, when both are EPUBs, word the note for EPUBs ("EPUB copies can't be compared in the browser; that copy stays").

2. **No feedback while the merge dialog loads stored PDFs.**
   - **Where:** `library_dupes_ui.ts:34-35`.
   - **What happens:** the dialog opens only after every stored PDF (up to 36 MB each) is read from IndexedDB. The click gives no busy state.
   - **Fix:** open the modal at once with "Comparing files…" (`aria-busy`), then render the plan.

3. **The pause message says "records" when PDF links were refused.**
   - **Where:** `job.js:122`.
   - **What happens:** PDF-lookup refusals (`at.type === 'pdf'`) also raise `refusedInRow`. Three refused PDF links pause the job with "refused 3 records".
   - **Fix:** count PDF refusals separately, or word the message "3 records or PDF links".

4. **`it.refusals` is not reset when the site answers.**
   - **Where:** `job.js:106`.
   - **What happens:** a record refused once whose retry then works keeps `refusals = 1`. A later PDF 403 on it then subtracts one too many from `throttles`.
   - **Data loss:** none. `Math.max(0, …)` clamps the count, and this only shortens a backoff.
   - **Fix:** reset `refusals` per phase. Use separate counters for the record and the PDF, or clear it in `recordSaved`.

## Clean room

No copying found in the new flow and throttle code.

## What is sound

- **`runDuplicateMerge`:**
  - Desktop stops at the first failed Rust step and saves nothing when the first step fails.
  - The kept record is saved through `persistDocMutation`, so rename-on-edit follows.
  - Browser copies go to the trash, so they can be recovered.
- **`fileRelation`:** stored-but-unreadable files are never called "different". Without loaded bytes there is no second stored copy and no silent loss.
- **403 handling:** records are now refused one by one. 429 and 503 keep the original pause logic. The tests drive the real worker with the Atypon adapter.
- **File sizes:** every touched file is under 1,000 lines. The largest is `background.js` at 538 lines.
