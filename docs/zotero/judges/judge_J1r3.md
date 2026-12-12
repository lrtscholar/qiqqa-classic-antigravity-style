# Judge J1r3: round 3 for Z1 (connector), Z3 (attachments), and Z8 items 1–2

## Checks run

- **Node suites:** `browser_capture_*` (fix2 included), `connector_receiver` and `attachments*`. All 96 tests pass.
- **`cargo test -p folio-app`:**
  - `connector`: 43 pass.
  - `merg`: 8 pass.
  - `attachment`: 13 pass.
- **Two reproductions of my own** (in `/tmp/j1r3`, nothing in the repo was changed):
  - The real service worker, through `ext_worker_harness`, with four Atypon items. Three of them answer 403.
  - `planDuplicateMerge` on two browser-build records whose PDFs are stored but not loaded yet.

## Round-2 findings: status

| # | Status | Evidence |
|---|---|---|
| 1 A lasting 403 blocks the batch; fallbacks skipped | **Fixed** (one side effect, finding 2) | `job.js:98-112`: a 403 counts as one of the item's tries, and the item fails after `MAX_ATTEMPTS`. `core.js:131` `isPushBack` makes `generic.js:207/266`, `publishers.js:96` and `ebsco.js:296` fall through on a 403. The fix2 tests drive the real worker. |
| 2 Merges and extras edits skip the rename | **Fixed** | `main_library_actions.ts:125` (desktop) and `:135` (browser) both save through `persistDocMutation`. `PersistDocOptions.bibtexRaw` keeps the merge's BibTeX. Rust ignores a null `bibtexRaw` (`engine_desktop_docs.rs:190`), so later edits do not wipe it. |
| 3 Browser merge loses the copy's different file | **Fixed**, but with a regression (finding 1) | `library_dupes_core.ts:315-342`, `main_library_actions.ts:101-115`. A copy whose file cannot be kept stays unmerged, and the toast says why. |
| 4 Renames after an edit cannot be undone | **Fixed** | `file_rename_on_edit.ts:93-103` and `app_state.ts:463-477`. The toast's Undo is a real button with a name, inside the `role=status` region. The test presses Undo. |
| 5 "Add all pages" lives only in the popup | **Fixed** | `background.js:287-366`. The walk state is stored after every page. The alarm and the worker's start-up resume a running walk. Stop works, and starting a save ends the walk. |
| 6 Pages pass the cap; new pages override unticks | **Fixed** | `pages.js:56-70` and `:107`, `pickNewItems` at `:118`, `popup.js:286-380` |
| 7 Source-text tests | **Mostly fixed** | `ext_worker_harness.ts` runs `background.js` in a vm. One regex wiring test is left (`attachments_fix1.test.ts:223-234`). The reason is given: the `main_*` modules import pdf.js. |

## Scores

| Cat | Score |
|---|---|
| A Correctness | 9.3 |
| B Parity | 9.5 |
| C Guardrails and security | 9.6 |
| D Data safety | 9.4 |
| E UX and accessibility | 9.5 |
| F Code quality and tests | 9.5 |

**Not passing:** A and D are below 9.5.

## Findings

### Major

1. **Browser build: identical PDFs that are stored but not loaded are treated as different files, so a merge breaks the annotations.**
   - **Where:** `library_dupes_core.ts:97-112`.
   - **What changed:** `hasFile` now counts `browserStoredPdf`, but `sameFile` compares only content hashes or bytes that are loaded. After a reload, every browser record has `browserStoredPdf: true` and no `localPdfBytes` (`browser_library_store.ts:62-64`). So `sameFile` returns false for two copies of the same PDF.
   - **Reproduced:** keep and copy both `{browserStoredPdf: true}` with one highlight on the copy. The result was `differentFileIds = ["c"]`, `annotationsAsText = 1`, `annotationsMoved = 0`.
   - **Effects when merging the usual case (the same paper imported twice):**
     - The copy's highlights are flattened to text in the comments instead of moving with their positions.
     - The dialog warns that a file will be lost.
     - `keepDifferentFiles` then stores a second copy of the same PDF as "File of merged copy".
   - **Why it is a regression:** before round 2, these annotations moved.
   - **Fix:**
     - In the browser, call `ensureBrowserPdfBytes` for every record in the duplicate set before `openDuplicateMergeDialog` plans the merge. Or compare stored-blob hashes.
     - Make `sameFile` treat "stored, not loaded" as unknown rather than different.
   - **Test to add:** "two stored-only copies with the same bytes → annotations move, nothing kept as an attachment".

### Minor

2. **Two records in a row that the user has no access to pause the whole batch.**
   - **Where:** `job.js:96` and `:114`.
   - **What happens:**
     - A 403 still adds to `job.throttles`, and nothing resets it when an item fails because of 403s.
     - Each refused item uses 2 throttles, so the 4th 403 pauses the job.
     - The pause message says "refused the request (HTTP 403) 4 times in a row… so your library access is not locked".
   - **Reproduced with the real worker:** items a, b and c answer 403, d is fine. The job ended `paused`, with a and b failed and c and d still queued, after waits of 4.5 s, 9.5 s and 14 s.
   - **Why it matters:** on a results page with mixed access, the user has to press Resume every two items.
   - **Fix:** when an item fails after its 403 tries, take its 403s back off `job.throttles` (or reset it), and pause only after 403s on, say, 3 different items in a row. Word the message per item ("2 records in a row were refused").

3. **Browser merge: the plan still includes copies that were left out.**
   - **Where:** `main_library_actions.ts:111`.
   - **What happens:** `plan` was built with every copy, so `plan.tags`, `fill` and `rating` still take values from copies that `keepDifferentFiles` refused. The kept record gets tags and details from a copy that was not merged and still exists.
   - **Data loss:** none.
   - **Fix:** recompute the plan with `mergedOthers` (`planDuplicateMerge(plan.keep, mergedOthers, …)`) before `applyDuplicateMerge`.

4. **One regex wiring test is left.**
   - **Where:** `attachments_fix1.test.ts:223-234`.
   - **What it checks:** the wiring of the merge and the item-type edit to `persistDocMutation`, by matching source text.
   - **Why it is minor:** this is acceptable given the pdf.js import. A thin injectable seam would make it a behaviour test: pass `persistDocMutation` into `applyMergeNow`.

## Clean room

No copying found. The new walk, throttle and merge code is original.

## What is sound

- **Worker harness:** it is a real end-to-end harness, not a tautology. It runs the real `background.js` with the adapters over a fake fetch, and it records the timers.
- **Page walk:**
  - It is paced 1–2 s between pages and capped exactly at the batch limit.
  - It is resumable and stoppable.
  - It is refused while a save is running.
  - It only follows next pages on the same site (`pages.js:25-28`).
- **Messages:** worker messages are checked by `sender.id`.
- **Token file:** it is now created at 0600 from the moment it exists (`local_api.rs:103-119`).
- **Toast Undo:** it reuses the dialog's `undoRenames` and reports partial failures.
