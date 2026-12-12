# Judge J1r2: round 2 for Z1 (connector), Z3 (attachments), and Z8 items 1–2 (collections, proxy offer)

## Checks run

- Node suites: `browser_capture_{ext,adapters,snapshot,store,z8,fix1}`, `connector_receiver`, `attachments`, `attachments_fix1`. All 82 tests pass.
- `cargo test -p folio-app`:
  - `connector`: 43 pass.
  - `attachment`: 13 pass.
  - `merg`: 8 pass.
- I also reproduced the throttling loop in Node with `lib/job.js` (finding 1).

## Round-1 findings: status

| # | Status | Evidence |
|---|---|---|
| 1 Snapshot on wrong record | Fixed | `job.js:122-132`. A snapshot links to the last save only when it is the same page, the same tab, the job is done and finished under 30 min ago. `background.js:274` uses this. |
| 2 EBSCO detail page has no PDF | Fixed | `ebsco.js:91-94` and `:124-126` |
| 3 Viewer opened before the record | Fixed | `ebsco.js:174-183`. The detail page is fetched first, then a paced wait. The AN guard is kept. |
| 4 EBSCO research fallback | Fixed | `ebsco.js:298-303` (`listsPdf` gate) |
| 5 No throttling backoff | Partly | The backoff exists (`job.js:91-108`). But 403 now counts as throttling and never fails an item (new finding 1). |
| 6 Merge leaves attachments in the trash | Fixed (desktop), Partly (browser) | `engine_desktop_merge.rs:247-262`. The test checks that files survive a purge and that the ops replay. The browser build does not keep the copy's different file (finding 3). |
| 7a All-pages mode | Fixed | `lib/pages.js`, `popup.js:286-317` |
| 7b Rename after an edit | Fixed | `main_shell_actions.ts:163` calls `file_rename_on_edit.ts` |
| 8 Files over 1,000 lines | Fixed | `connector_hub.rs` 943, `engine_attachments.rs` 887, `connector.rs` 933 |
| 9 Zotero mode skips the token everywhere | Fixed | `connector.rs:372-377`, `:580-581` |
| 10 Entity-encoded schemes | Fixed | `connector_snapshot.rs:34-107`, `:223`. Opened copies get a CSP `<meta>` (`:113`). |
| 11 Path-only EBSCO research detection | Fixed | `ebsco.js:225-233`, `:254` |
| 12 Highlight inside a highlight | Fixed | `attachment_viewer.ts:284-289`, `snapshot_anchor.ts:80` |
| 13 Duplicates never get their PDF | Fixed | `connector_hub.rs:138-160`, `job.js:145-152` |
| 14 Minimum Chrome version | Fixed | Set to 121 |
| 15 Waiting PDFs not renamed | Fixed | `connector_hub.rs:402-450`, `cmd_connector.rs:77-83`, `main_attachments.ts:59-74`. `src-tauri` was not compiled. |

## Scores

| Cat | Score |
|---|---|
| A Correctness | 9.0 |
| B Parity | 9.3 |
| C Guardrails and security | 9.6 |
| D Data safety | 9.3 |
| E UX and accessibility | 9.4 |
| F Code quality and tests | 9.2 |

**Not passing:** A, B, D, E and F are below 9.5.

## Findings

### Major

1. **A lasting HTTP 403 blocks the whole batch forever, and fallbacks no longer run.**
   - **Where:** `lib/core.js:121-123` and `:292`, `lib/job.js:91-108` and `:185-191`, `background.js:126` and `:152`.
   - **What happens:**
     - Every 403 without a robot-check marker becomes a `ThrottleError`.
     - `Job.throttled` never adds to `attempts`, and after 4 in a row it pauses the job.
     - `Job.resume` resets `throttles`, and `nextAction` picks the same queued item again.
   - **Reproduced:** 4×403, then resume, repeated 3 times. The result each time was `paused`, `attempts 0`, and the same item first. The item never becomes "failed". Every item behind it waits until the user cancels the whole job.
   - **Why it matters:** many sites answer a single record with a lasting 403 when the user has no access to it.
   - **Fallbacks:** adapters now rethrow throttling, so a 403 skips the old fallback:
     - `generic.js:207`: a 403 export link used to fall back to the page's own tags.
     - `publishers.js:96`: a 403 on Atypon's POST `downloadCitation` used to fall back to GET.
     - In both cases the item now goes into the backoff loop.
   - **Fix:**
     - Count a 403 throttle as one of the item's tries, so the item fails after `MAX_ATTEMPTS` 403s in a row, while 429/503 keep the current behaviour.
     - Or: after a Resume, a 403 on the same item fails that item instead of pausing again.
     - In `tryExport` and the Atypon POST, rethrow only 429/503 and let a 403 fall through to the next source.
   - **Tests to add:** "403 twice on one item → item failed, next item runs", and "generic export link 403 → embedded record saved".

### Minor

2. **Edits that skip `persistDocMutation` never rename files.**
   - **Where:** `main_library_actions.ts:113-130` (merge), and the extras-only fields (volume, pages) used by `renameFieldsOf`.
   - **What happens:** the merge calls `update_document_bibliographic_fields` directly. The kept record's details can change, but its template-named files keep their old names.
   - **Fix:** call `scheduleRenameAfterEdit(plan.keep)` after the merge saves. Also call it from the extras save path.

3. **Browser build: a merged copy's different file still ends up only in the trash.**
   - **Where:** `main_library_actions.ts:136-139`, `attachments_core.ts:304-326`.
   - **What happens:** only the attachment rows move. The copy's primary PDF is lost when the trash is emptied, and the toast does not say so.
   - **Fix:** when the copy's primary differs from the kept record's, store its bytes as a browser attachment of the kept record before trashing the copy. This is what the desktop's `primary_as_attachment` does.

4. **Renames after an edit cannot be undone.**
   - **Where:** `file_rename_on_edit.ts:86-96`.
   - **What happens:** stored names are changed silently after 1.2 s, and the only remedy the toast offers is to turn the setting off. The manual rename dialog does offer an undo.
   - **Fix:** add an **Undo** action to the toast that applies the reverse rows.

5. **"Add all pages" lives only in the popup.**
   - **Where:** `popup.js:270-317`.
   - **What happens:** closing the popup (a click on the page) silently drops the walk and its results. That can take up to 50 pages × 1–2 s.
   - **Fix:** run the walk in the service worker with the job's persisted state. Or at least warn "Keep this window open" while walking.

6. **Pages can push the list past the batch limit, and new pages override the user's picks.**
   - **Where:** `pages.js:77` and `:89`, `popup.js:305`.
   - **What happens:**
     - The limit is checked before each page is loaded, so one page can go past it. `Job.create` then cuts the list.
     - Items from new pages are always ticked, even after the user unticked everything.
   - **Fix:** take a page only while the total is under the limit. Start new items with the state of the "select all" box.

7. **Many "wiring" tests only match source text with regexes.**
   - **Where:** `browser_capture_fix1.test.ts:81-95`, `:115-118`, `:204-215`, and `attachments_fix1.test.ts:90-103`.
   - **What happens:** these check that a string is present, not how the code behaves. `runJob`/`stepRecord` with a 403 and the edit → rename flow are not tested end to end.
   - **Fix:** use the extension harness to drive `stepRecord` with fake `chrome` and `fetch`, and drive `scheduleRenameAfterEdit` with fake timers.

## Clean room

No copying found. `pages.js`, the throttle logic and the rename-on-edit planner are original. The next-page heuristics (`rel=next`, "Next" labels) are generic.

## What is sound

- **Token rules:** Zotero mode skips the token only on Zotero's four endpoints. Folio's own endpoints always need it.
- **Snapshots:** the sanitiser decodes `&#x73;`, `&colon;` and similar before checking schemes. Opened copies carry a no-script CSP.
- **Merge (desktop):**
  - Attachments move inside the transaction.
  - A different primary file becomes a stored attachment that shares the blob.
  - Ops are written after commit and replay on a second store.
  - Trashed attachments stay with the copy.
- **Rename after edit:**
  - Only template-named files follow an edit; hand-named files and snapshots keep their names.
  - Linked files are renamed only after a confirm.
  - Edit bursts are combined into one rename.
- **Throttling for 429/503:** waits double up to 60 s with jitter, Retry-After is respected, the job pauses after 4 in a row, and a Retry-After over 10 minutes pauses at once with a clear message.
