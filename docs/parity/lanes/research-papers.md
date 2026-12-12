# Research Studio · Papers

The Papers view uses the active library supplied by Research Studio. It adds no network requests,
models or background polling. The host handles project writes, the evidence editor,
Reader, Focus and the full synthesis matrix. Ten rounds have requested fixes. Independent re-review of the latest changes is pending.

| Workflow | Implementation | Checks |
| --- | --- | --- |
| Find and organize papers | `research_papers.ts` and `research_papers_core.ts` search titles, creators, years, tags, stages, venues, DOIs and citation keys. Stage, favourite and sort controls work across Library, Project and Discover. Add and remove actions update membership only after the host confirms a save. | Search and sorting tests, 10,000-record catalog, failed save and empty library |
| Discover related reading | The current question and selected papers guide the ranking. Each matched question term adds 6 points, each shared whole tag 4, each shared full author name 3 and each remaining shared title or tag term 2. Up to four question terms, three tags, three names and four other terms count per paper. Folio’s import, capture and sync markers stay searchable without affecting relevance. | Question-only discovery, self-matches, duplicated tags, accented text, non-Latin terms and workflow tags |
| Compare two papers | Compare pins the first paper and waits for the reader to pick the second. Related uses only the pinned paper. The two columns show shared terms, terms unique to each title or tag list, recorded author names, whole tags and saved sources. End comparison restores the previous filters. | Anchor exclusion, shared and unique terms, responsive layouts, comparison restored after leaving the view |
| Collect evidence | `research_papers_detail.ts` separates abstracts, highlights, highlight comments, reading notes, box notes and box excerpts. Capture sends the entire source or a selection confined to that passage. New note opens the project editor for the selected paper. Valid page links open the Reader. Sample sources carry an explicit label. | Source kind, document ID and page checks, hostile text escaping, selection capture and page navigation |
| Inspect the matrix | Saved columns line up by column ID. Verified entries, unchecked manual entries and suggestions retain different labels. An unchecked model answer without a matched quote cannot be captured. Abstracts and unpaged notes omit the matrix’s synthetic page 1. | Missing or removed columns, page provenance, unsupported suggestions and checked entries |
| Keep controls usable | `styles/research_papers.css` adapts to the available pane width. The catalog renders 20 rows at once. Source pages show up to six annotations per paper or six matrix columns. Search retains focus and caret while narrowing results. | Keyboard input, narrow windows, long metadata, contrast, clipping and target size |

## Scope and limitations

- Connections are explicit metadata overlaps. The view makes no claim about author identity, citation relationships or agreement between results.
- Search scans catalog metadata. Annotations are loaded for the displayed papers on the Annotations tab. Matrix opens saved cells without generating or verifying answers.
- The last project view is remembered in memory. An explicit jump to a paper clears filters. A project switch starts a fresh view.
- The stage menu shows up to 40 stages. Additional imported stages remain searchable.
- The integrated Vite configuration places `research_papers_core`, `research_papers` and `research_papers_detail` in `shell-research`.

## Initial lane verification

`apps/desktop/tests/unit/research_papers.test.ts` covers the ranking, filtering, comparison, rendering and source rules.
The isolated Chromium exercise uses a temporary host with the Research Studio callback contract, local test records
and the repository audit in `e2e/fixtures.ts`. It checks the component separately from the final dashboard, theme
and native Reader wiring. Integrated persona checks and independent review belong to the Research Studio branch.

On the lane checkout, TypeScript and the npm license check passed. All 13 Papers unit tests passed.
The first full run hit a journal timing assertion and the existing unreachable-Ollama test found a live server.
The serial rerun passed 611 tests, including the journal timing test. The 11 Deep OCR tests passed separately
with Node's `--no-experimental-fetch` flag to exercise the unreachable-server path without stopping Ollama.
The isolated Chromium exercise passed 21 audit states across 330–1180 px viewports.

## Round 1 fixes on the integrated branch

[The first independent review](judge-research-papers-r1.md) identified two explorer changes.

- Finding 3. The matrix answer and its saved source each have a Capture button and an independent
  source record. Model answers keep their verification status and model label. Saved text retains its
  recorded origin, document ID and real location. This also distinguishes a reader’s notes from article
  text. Selections spanning two passages or using the other passage’s button are rejected.
- Finding 6. `apps/desktop/e2e/research_papers.spec.ts` opens Papers through Home and uses the real
  project store and evidence editor. It checks a failed write, keyboard focus through the final removal,
  search caret stability, comparison restoration, two narrow layouts and persisted evidence after
  selecting a substring in each matrix passage. Removing the current paper focuses its neighbor.
- For finding 4, Papers labels EPUB links and saved matrix origins by chapter. The cold native Reader
  jump and the shared shell changes for findings 1, 2 and 5 belong to the integration branch.

After fast-forwarding to `fa76908`, TypeScript and the production Vite build passed. All 43 targeted
tests passed across the Papers, HTML safety, inline style, Vite layers, local store and Reader evidence
matrix suites. The 15 Papers tests include separate model and saved-text captures, unsupported sources,
unpaged notes and both EPUB types. The new Playwright spec passed 30 cases across all ten personas
against the production bundle in Chrome on port 45891. The lane’s browser tests do not exercise native
library hydration or cold EPUB loading.

## Round 2 browser catalog fix

The second review found that a tab could overwrite another tab’s tag when saving an unrelated import.
Finding 2 is addressed in `browser_library.ts` and `browser_library_store.ts` on top of `2f4a6fe`.
The native bundle viewer in finding 1 belongs to the integration branch.

- The browser records the version of each user paper actually read or saved. It snapshots only changed
  records for a write. Loading PDF bytes alone leaves the metadata clean. A later edit remains pending
  when an earlier write completes.
- A notification refreshes unchanged local records and keeps local drafts. A notification with no
  changes preserves the active catalog and its controls. An open Papers search and a pending tag keep
  their text and selection when the view needs to redraw.
- IndexedDB checks the prior version of each changed or deleted record in the same transaction as its
  write. A concurrent edit to the same paper aborts that transaction and warns the user to copy the
  unsaved edits before reloading. There is no automatic conflict resolution for competing edits.
- Permanent deletion markers still take precedence, including when a stale tab imports another paper.
  A partial read cannot by itself mark a damaged paper deleted.

`tests/unit/browser_library_tabs.test.ts` covers pending imports, edits during a save, clean and dirty
refreshes, cached PDF identity, partial reads, pending deletions and trash transitions.
`e2e/browser_library_tabs.spec.ts` uses synthetic references in two tabs sharing the same browser
storage. It checks search, project membership and persistence after reload, observes exactly which
rows an import writes with broadcasts disabled, and verifies both a same-paper conflict and a draft
tag that remains editable during a refresh.

TypeScript and the production Vite build passed. All 73 targeted unit and guardrail checks passed.
The four new Playwright tests passed in all ten personas on port 45891 (40 cases). Five existing
Mateo checks also passed for PDF persistence across reloads, failed imports, trash and restore,
permanent deletion and cleanup retries, and cross-tab collection recovery.

## Round 3 reading notes and annotations

The first finding in the third review was reproduced in Chrome on the previous lane build.
Opening a stale record and importing an unrelated bibliography each erased the other tab's note.
The archive, chapter locator and abstract findings are tracked on the integration branch.

- `doc_extra_store.ts` compares the last observed fields, the editor's current values and the
  latest saved data. A clean field takes the saved value. Changes to different papers, fields,
  marks and OCR pages can commit together. A competing edit or deletion keeps its original
  comparison point, so a later import cannot turn the unresolved draft into an overwrite.
- `browser_library.ts` uses the shared `local_revision_lock.ts` writer per catalog, including
  during cleanup. The catalog's `folio-document-details` IndexedDB receipt contains a hash
  and timestamp. Notes keep their original storage key. A window with a delayed
  storage update retries before editing. Completed permanent deletion markers still take
  precedence. Native and staged Zotero saves retain their synchronous result.
- Storage notifications refresh open Papers annotations even without a tag change. Refresh waits
  for unfinished text and open annotation dialogs. The classic editor shows competing reading
  notes and lets the reader keep both. A newer edit during that choice prompts a fresh review.
  Other competing fields stay open for copying. Browser close protection applies during writes
  and while edits are unresolved. Recovery in this window cannot survive a forced process exit.
- `tests/unit/doc_extra_store.test.ts` exercises 12 cases including stale defaults, overlapping edits,
  deleted marks, independent fields of the same mark, cleanup, legacy rows, blocked storage,
  quotas and atomic Zotero replacements. TypeScript, the production Vite build and all 126
  targeted unit and guardrail checks passed. Vite reported the existing mixed static and dynamic
  import of `main_library_actions.ts`.
- The final production Chrome run on port 45705 passed all 28 targeted cases across Mateo
  and Arthur. `e2e/browser_library_tabs.spec.ts` checks the two review sequences through
  reload, delayed storage reads with notifications disabled, a stale open after permanent
  deletion, an active selection during a competing edit, keeping both notes, retrying a
  quota failure and eight rounds of simultaneous writes in two windows without Web Locks.
  Existing cleanup retries, unavailable IndexedDB and simulated native saves also passed.
  This lane did not run an installed desktop executable or the full suite.

## Round 4 focused reading notes

Finding 1 concerned a reload before the Personal review comments field lost focus.
The evidence editor, catalog refresh around the editor and classic chapter labels are tracked on
the integration branch.

- `qiqqa_doc_metadata_panel.ts` records each input against its paper and submits on change, blur
  or removal of the inspector. Redrawing the panel preserves the draft, including a leading blank line.
- `doc_extra_store.ts` compares input with the last acknowledged text. A queued write or unrelated
  import cannot publish unfinished text or replace it with older comments. Saving the exact revision
  or undoing the change clears its protection. A competing note keeps the two versions separate.
- `browser_library.ts` guards reload and catalog changes from the first edit through the write.
  A desktop close request during editing tells the reader how to save. After a failed desktop save,
  the close dialog lets the reader copy the draft, retry, or confirm discarding that revision.
  Drafts remain in this window and cannot survive a forced process exit or a confirmed browser reload.

The lane merged `9b72812` before these changes. TypeScript, the production Vite build and 126 targeted
unit and guardrail checks passed, including the new `tests/unit/doc_extra_store.test.ts` cases.
Vite reported the existing mixed import of `main_library_actions.ts`.

All 30 cases in `e2e/browser_library_tabs.spec.ts` passed in production Chrome on port 45722
across Mateo and Arthur. The tests cancel real reloads before blur, exercise simultaneous edits
and a queued writer, replace the inspector, switch rows, and verify the saved text after reload.
Four additional desktop close checks passed across those profiles with both the pinned and updated
simulated Tauri fixtures, including the recovery dialog accessibility audit, retry and confirmed
discard. This lane did not run an installed desktop executable or the full suite.

## Round 5 backup ownership and deleted papers

This lane merged `327c083` and handled findings 1 and 3. The integration branch tracks
project membership and focus in finding 2.

- A unified restore checks the library and paper identities before writing. It checks again at
  confirmation, including the current IndexedDB records and permanent deletions. Restoration adds
  missing browser references, leaves existing records and PDF links intact, and rolls back suite
  changes on a failed write. Startup no longer mounts an unowned pending backup.
- A named browser library can be recreated after its directory is lost. A backup for another
  existing library must be opened there for full restore. Browser users can also recover portable
  references and annotations separately in a new library, including from an older file without an
  owner. This leaves existing suites untouched. Desktop restore requires the original vault and its
  live papers. Ordinary suite-only backups retain their full restore operation.
- The private suite snapshot includes saved reading notes, ink, OCR and custom metadata.
  The restore protects other catalogs’ annotations and collections and retains local PDF passwords.
  The portable reference block excludes those passwords, file paths, cached chapters and page OCR.
  Shared CSL citations exclude private extra notes, archive locations and URLs with credentials,
  malformed authorities, queries, fragments or session parameters. Plain bibliographic links remain.
- If another window permanently deletes a paper with a draft, a dialog keeps the exact text
  available for copying. The reader can keep it in the window, review it again or explicitly
  confirm discarding it. The draft cannot recreate the paper and remains vulnerable to a forced exit.

TypeScript, the production build and 171 targeted unit and guardrail checks passed. Vite reported
the existing mixed import of `main_library_actions.ts`.

All 22 targeted production Chrome checks passed on port 45722 across Mateo and Arthur. They
covered two-window deletion and draft recovery, conflicting notes, desktop close, cross-library
ID collisions, changes between preview and confirmation, a fresh browser profile, legacy files,
the old pending key, full suite round trips, a denied storage write and simulated desktop restore.
This lane did not run an installed desktop binary or the full suite.

## Round 6 fresh backups across browser windows

This lane merged `bbf4be1` before addressing the missing papers in a second window’s export.

- A successful restore announces the change on the destination library’s channel after its
  transaction commits. Open windows reload committed rows and reconcile saved annotations.
- Unified browser export reads the saved rows directly from IndexedDB even if the tab missed
  every notification. It refreshes a stale view and uses the saved annotations from the same
  private snapshot for the portable reference block. A damaged row or pending local edit stops
  the export. PDFs remain on this device.
- File checksums take time. Before starting the download, the exporter checks the owner, all
  active records including attachment metadata, and the saved suites again inside a second
  read transaction. If a writer changed them, Folio explains why the reader should retry.
  Neither the export nor the restore notification requires Web Locks.

The production Chrome regression starts with Alpha in one profile and Beta in another. It
restores Alpha beside Beta, exports from the second tab, opens the restored annotation in
Papers and recovers both papers and notes from that download alone in a third profile. It
repeats the workflow without broadcast or storage events and without Web Locks. Additional
cases cover a suspended empty tab, a delayed note writer, a changed attachment or comment
during hashing, a trash move and a damaged record.

Node 22.24.0 passed TypeScript, the Vite production build and all 188 targeted unit and
guardrail checks. Vite repeated the existing mixed import warning for `main_library_actions.ts`.
All 22 production Chrome cases passed serially on port 45722, covering the unified library
tests and the existing vault round trip in Mateo and Arthur. Native behavior used the simulated
Tauri bridge. This lane did not run the installed desktop binary or the full suite.

## Round 7 primary PDF replacement

This lane merged `488e9f6` before addressing findings 1 and 2.

- Replacing a browser PDF reads the original from IndexedDB, including after an ordinary reload
  or a backup restore. The attachment store first commits a separate copy with its file name,
  ownership and bytes. The catalog then checks the paper version and original bytes before
  replacing them. The final removal compares both attachments. A failed operation rolls back
  only matching copies. An interrupted exchange can leave extra copies rather than deleting
  an unverified file.
- The catalog writes a new revision with each PDF. The initiating window updates its baseline
  after a successful exchange. Peer windows refresh the attachment list and drop superseded
  PDF buffers. The Reader distinguishes different byte buffers under one paper ID, resets
  file-specific search results and reads the saved PDF again on explicit reopen.
- `e2e/browser_primary.spec.ts` compares two equal-length PDFs byte for byte, checks their
  distinct selectable text in a warm Reader and through Papers, and injects read, preservation,
  primary-write and cleanup failures. It also exercises a missing original, a concurrent rename,
  two competing promotions, absent notifications and operation without Web Locks.

On Node 22.24.0, TypeScript, the Vite production build and 228 targeted checks passed.
Vite reported the existing mixed import of `main_library_actions.ts`. All 16 targeted Chrome
cases passed serially on port 45722 across Mateo and Arthur, including PDF import, trash cleanup
and collection restore. One Arthur test initially opened the command palette before the library
loaded. It passed after waiting for the loaded record. No installed executable or full suite ran.

## Round 7 saving after a restore

This lane merged `f8ad7ef` before addressing finding 3.

- A unified restore and a user-selected desktop suite recovery now identify all affected
  writers before changing data. This includes scoped document notes, Focus activity and text,
  Home and Knowledge, research projects, Writer, Word and Matrix. Existing lock names stay
  intact. A busy Web Lock or stale receipt stops the restore.
- The restore opens those writers’ exclusive IndexedDB transactions in one order. It stages
  the destination receipts under a shared random operation ID, checks the saved snapshot,
  applies and reads back the changes, then releases the writers before notifying other tabs.
  Receipts distinguish deleted stores from old files without revisions. Imported revision
  strings are hashed. A closed tab drops its uncommitted transactions automatically.
- A failed write rolls back only values still matching what the restore wrote. Tests cover
  quota denial, a refused receipt, a busy lock, old cache reads, a closed restoring tab,
  store deletion and a simulated desktop save failure with a later edit in another window.
  The already open peer saves two consecutive edits to Alpha, retains Beta, exports again
  and verifies its edits after reload, including with notifications and Web Locks disabled.

Node 22.24.0 passed TypeScript, the Vite production build and 309 targeted unit and guardrail
checks. Vite reported the existing mixed import and large chunk warnings. All 36 targeted
Chrome checks passed serially on port 45722 across Mateo and Arthur. After sharing the same
restore path with desktop suite recovery, both additional Chrome cases passed through
the simulated Tauri bridge. This lane did not run an installed executable or the full suite.

## Round 8 PDF locations, file ownership and peer edits

Merged the pinned Studio revision `79d22be` first. The separate `fffe02a` comment
records the Focus lane's change to locked Knowledge writes.

- Keep a stable identity for each browser PDF, separate from the change token used
  for Reader invalidation. Newly imported files use SHA-256 when available and a
  persistent random ID otherwise. The legacy original keeps its per-paper identity.
  Keep the imported filename and the chosen display name through both promotions.
- Project the matching highlights, boxes, ink, OCR, outline and password into Reader.
  Preserve archived file details through saves and metadata restores. Strip passwords
  from all exported versions. Personal review comments stay with their paper.
- Check metadata and bytes together on Reader open, including missed notifications.
  Discard stale searches and delayed results when the primary changes. Keep the
  requested page through PDF loading and cache the actual count by file revision.
- Keep previous-file marks, extracts and pages as readable history. Papers, Evidence,
  Practice, Writing, matrix and brief links require a matching file before jumping.
  A stale jump can explicitly open the current PDF without drawing previous marks.
  Old external locators without a verifiable mapping remain historical text.
- Route attachment redraws through the editor guard so changing another paper's
  primary in a peer window leaves a live review comment and its selection alone.

Node 22.24.0 passed TypeScript, the production build and 385 targeted unit and guardrail
checks. Vite retained the existing mixed import and large chunk warnings. Chrome passed
all 24 targeted Mateo checks serially on port 45722, including real page-three selection,
warm and cold jumps, missed events, file recovery after restore, focus, backup rollback
and simulated desktop validation. No installed executable or full-suite claim.

### Peer-change follow-up on the integrated Studio build

The Arthur profile exposed a further case where Research Bus interpreted hiding the
original highlight as a deletion and retracted its Matrix entry. File changes now
start a fresh annotation baseline while retaining bibliography edits. Browser page
links in the sync journal, notes and brief retain their PDF identity. Document-only
links still open the paper. A manual draft locator with no verifiable file stays text.
The peer tests now check the original Matrix line after searching the replacement
and select the exact Studio command instead of relying on palette ordering.

After fast-forwarding to `ed1ab8f`, the production build, TypeScript, 386 targeted
unit and guardrail checks and all ten browser-primary Arthur scenarios passed.

### Clipboard provenance

Reader clips, annotation links and captured text ranges now retain the PDF identity.
Deduplication and undo distinguish identical words from different files. A merged
clip covering more than one PDF cannot point to the first file. Clipboard Stack
declines an unavailable page jump, and the Evidence picker keeps previous-file
clips readable but disabled until that file returns. Clips from another library
remain in their own library context even where document IDs collide.

All 24 Arthur checks completed serially on `d611703`. The Clipboard follow-up passed
TypeScript, the production build with the existing warnings and 447 targeted unit
and guardrail checks on Node 22.24.0. Both Chrome profiles passed the new Reader
copy, reload, late event, cross-library, disabled jump, return and Evidence case
on port 45722. Its synthetic copy event leaves the system clipboard untouched.

## Round 9 · File identity and concurrent edits

- Clip Stack serializes shared changes and merges them by clip ID. Independent edits can coexist.
  Conflicting edits retain a draft, and undo checks the current stack before restoring an item.
  Captures in another library leave pins, notes and unrelated clips intact. A denied write leaves
  a retryable copy in this window. The isolated Clip Stack commit is `62c4b5d`.
- Desktop PDF links, Reader caches, clips and page details use the content hash. Promoting a
  file checks both hashes and the document and library IDs before the native engine moves files.
  Returning to the original PDF restores its marks. Unverified older desktop marks remain in
  history without a live jump or overlay.
- SQLite PDF locators carry an optional content hash. Existing serialized anchors still load.
  Highlight saves compare the displayed hash under the engine lock and keep the actual page
  rectangles. The annotation report labels previous or unverified PDFs. Pinned portals log
  both anchors ahead of the link so a fresh peer can replay it.
- Temporary evidence marks belong to one library, paper and file. Delayed callbacks cannot
  paint or dismiss another file’s quote. A first page added to a saved reading note uses the
  file shown in the editor and checks the source again on save. Historical pages retain their
  original identity.
- Matrix lines record the contributing annotation IDs and file IDs. Removing or moving one
  annotation preserves the others and the reader’s own text. A source jump appears for an
  unambiguous passage. Mixed cells, manually rewritten passages and unowned historical lines
  cannot be mistaken for a single synchronized highlight.

### Round 9 verification

- Node 22.24.0 passed the application type check, production build and 402 focused unit and
  guardrail checks. The build retained the existing mixed-import warning for the library
  actions module. A separate strict check of the new Papers unit tests and browser-primary
  scenarios used locally cached Node declarations.
- All 155 focused Rust tests passed across folio-app, folio-model, folio-import-qiqqa and
  folio-publish. Strict Clippy, formatting checks for the changed Rust files and an offline
  locked Tauri check passed. The temporary desktop lock and generated schemas are excluded.
- Chrome passed 60 serial cases in the Mateo and Arthur profiles on production preview
  port 45730. These covered primary swaps, Clip Stack windows, Papers, the evidence editor,
  the large catalog and cold EPUB retry. After tightening native swap validation and Matrix
  link handling, both profiles passed a 14-case follow-up including undo and denied writes.
  Copy tests used synthetic events. Desktop UI checks used a simulated Tauri bridge and local
  PDF responses. These checks exclude an installed desktop executable and the full suite.

## Round 10 · Source integrity in Papers and Reader

[The independent review](judge-research-papers-r10.md) identified seven issues.
`c1506cc` handles printed locators, `85ed86c` covers the source and storage changes,
and `9e7cd44` extends the same file checks to separate portal windows.

| Finding | Status | Change and regression coverage |
| --- | --- | --- |
| 1. Erasing a mark removed the saved source | Done | `matrix_authorship.ts`, `matrix_highlights.ts` and `matrix_store.ts` retain the answer, review decision, origin and quote independently of erasable marks. Tests reload an explicit selection and a checked model answer, erase an underline, then verify the restored jump and the kind sent to Evidence. |
| 2. Repeated words lost a locator | Done | The Matrix compares the file, page, quote and kind for an explicit capture. `research_papers_core.ts`, `research_papers_detail.ts` and `synthesis_matrix.ts` show each saved source separately. Duplicate captures of the same origin stay deduplicated. A correction with identical words retains its own working jump and Capture action. |
| 3. The first mark after a promotion could disappear from the Matrix | Done | `browser_library.ts` publishes the new file at promotion and peer adoption. `research_bus.ts` takes each acknowledged snapshot immediately and serializes downstream writes. `doc_extra_store.ts` excludes unsuccessful writes and in-progress annotations. The repeated-words browser test adds the second underline without a settling delay. |
| 4. Pins followed the paper or disappeared on reload | Done | `reader_portals.ts` waits for a successful save. The browser stores per-file pins in the same catalog transaction as the exchange. The existing `pin_document_portal` command checks the displayed hash under the engine lock. `main_doc_detail.ts` resolves each active pin by target anchor, including its actual caption and page. Tests cover rejected saves, retry, peer changes, two promotions, reload and Rust operation-log replay. |
| 5. Cross-page highlights repeated the entire selection on each page | Done | `qiqqa_reader_interactions.ts` and `qiqqa_reader_tools.ts` intersect the selection with the PDF text nodes on each page. `main_actions.ts` sends the corresponding quote and rectangles for every native annotation. Tests check partial sentences, individual Matrix sources and the exact page-two Evidence text. Direct Evidence capture offers a page choice. |
| 6. A checked note could silently open another page | Done | `pdf_file_details.ts` distinguishes measured page counts from catalog estimates. The Evidence editor and saved entry retain a printed page beyond the PDF length with a warning. Reader, Writing, Practice and brief exports avoid invalid links. Tests cover a one-page PDF with printed page 19, a cold open, correction to page 1 and a valid page 3 behind a one-page estimate. |
| 7. The native test assumed one clip | Done | `browser_primary_fixture.ts` validates the selected text in the rendered layer before dispatching the copy event. `browser_primary.spec.ts` checks the two distinct clip IDs and provenance links before replacement, while unavailable and after restoration. |

The portal window reads the requested library, paper and PDF before rendering its target.
Browser metadata and bytes come from the same read transaction. Desktop windows check the
document and hash before loading the local file. A stale link or invalid page displays an
error. Catalog summaries no longer introduce a synthetic page-two portal. The password lookup
uses the saved local file record and keeps credentials out of the link.

Older untagged browser pins stay with the file that was active at their first exchange
under this version. Missing historical quote or file information cannot be reconstructed.
Without a reliable page count, the Reader must first inspect the PDF before it can reject
an out-of-range page. A printed locator saved with a measured limit keeps that limit after reload.

### Round 10 verification

- Node 22.24.0 passed the application type check, a separate strict check of the changed
  tests and 1,307 serial unit tests with no skips. The export regression checks the location
  in Evidence CSV, Evidence Notes, Writing and a checked-only brief before and after a page
  correction. The license check found 55 permissively licensed shipped npm packages. Vite
  built successfully with the existing mixed-import warning for `main_library_actions.ts`.
- All 134 offline `folio-app` tests passed, including the portal payload and peer replay.
  Strict Clippy passed for all `folio-app` and desktop targets. Formatting checks passed on
  the changed Rust files. The locked offline Tauri check passed for the application and its
  tests. The desktop Rust test verified the encoded portal URL with reserved characters and
  a non-ASCII document ID.
  The temporary desktop lock and generated schemas are excluded from these commits.
- Chrome passed 82 serial cases in the Mateo and Arthur profiles on production preview
  port 45739. These covered primary PDF replacement, source restoration, Clip Stack windows,
  the evidence editor, Papers, the 501-paper catalog and cold EPUB retry. All 38 follow-up
  cases passed on the final bundle, including the new source scenarios, the prior hover
  and return flow, immediate annotation delivery and peer promotions. The dedicated
  popout audit passed at 400 px in both themes after increasing the header contrast.
  Checks used disposable browser state, in-memory PDFs, simulated desktop commands and
  synthetic copy events. External requests were blocked. This lane did not run the entire
  end-to-end suite or launch an installed desktop app.

## Round 11 · Source identity, recovery and Reader windows

| Finding | Status | Change and regression |
| --- | --- | --- |
| 1. Matrix Undo detached the source and unlocked model answers | Fixed | `matrix_authorship.ts` follows native undo and redo groups, including composition, and restores attribution with the text. Normal edits clear verification. A rewritten unsupported answer still needs review after a reload. `matrix_store.ts` keeps conflicting edits recoverable. `matrix_history.test.ts`, `research_writing_concurrency.test.ts` and the full Matrix browser checks cover the transitions. |
| 2. Pop Out Reader opened metadata instead of the chosen PDF | Fixed in Reader | Both Reader and split pane include the library, document, file and page. `saved_reader_pdf.ts` checks the current file and reads local credentials in the receiving window. `split_pane_doc.ts` navigates the actual PDF page tree and rejects invalid destinations. `browser_primary_sources.spec.ts` covers a three-page PDF, a changed primary, bad links, focus and a 400 px window. The Windows command that forwards the file parameter is integrated separately. |
| 3. EPUB highlights sent the digits of a CFI as a page | Fixed | `epub_reader.ts` measures selection endpoints. The toolbar and popup keep the chapter number for display, the CFI for the range and the zero-based spine index for the vault. The browser fixture and Rust tests cover the first and third chapters. |
| 4. Evidence opened the last chapter for an invalid chapter number | Fixed | The editor, Evidence, Writing and brief use the loaded spine length and keep unresolved locations as text across reload. A cold Reader warns and offers an explicit jump to chapter 1. `research_library.spec.ts` and `research_papers_files.test.ts` cover chapter 19 of a three-chapter book, export and correction. |
| 5. Erased marks stayed in native reports | Fixed for newly saved marks | `main_reader_annotations.ts` retains native IDs, anchor IDs and versions. The eraser, inspector and sidebar await the native change before confirming removal. Failed local storage triggers a compensating native change. Undo restores the same IDs. `engine_research.rs` checks the whole batch and commits SQLite changes with the replay log. `tests_attachments.rs` checks report contents, stale versions, failed commits, peer replay and file swaps. Legacy marks with no recorded native ID remain local. Matching by quote could erase someone else's identical passage. |
| 6. Private backup omitted browser portal pins | Fixed | `browser_library_store.ts` archives current and inactive pins by paper and PDF. Private restore validates and merges in the document transaction. Reattaching matching bytes reconnects the pins. Portable references stay free of private pins. The browser tests restore into a fresh profile and try a different file first. |
| 7. Copy with Citation named only the first page | Fixed | `reader_clip_events.ts` formats PDF page ranges and EPUB chapter labels. `reader_copy.test.ts` and a production selection copied to an in-memory clipboard cover the range. |
| 8. Pin disappeared while moving to a keyboard preview | Confirmed | The integrated change in `831190a` kept the preview open under the pointer through the prior dismissal delay. The missed-peer test rejected the stale pin. |

### Verification and handoff

- The application and all changed test files passed strict TypeScript checks with Node 22. A separate test check used cached Node declarations and exposed an older fixture with an invalid EPUB kind. All 14 concurrency tests passed with the corrected fixture. Vite built the production bundle with the existing mixed-import warning for `main_library_actions.ts`. A focused Node run passed 51 cases including the HTML, command and Vite layer checks. Earlier runs also exercised the private backup and Matrix conflict paths.
- Serial Chrome checks on loopback port 45784 passed ten Matrix and stale-source cases and four private recovery cases across Mateo and Arthur. Mateo also passed the two Reader pop-outs, both portal windows, the clipboard range, three native erasure scenarios, cold chapter retry, unresolved chapter correction and both EPUB highlight controls. Tests used disposable browser storage, synthetic files, simulated desktop commands and blocked external requests. The pop-out tests navigate with End so they work when the page field is hidden.
- Both new offline `folio-app` Reader tests passed with one build job and one test thread. Formatting checks passed on the changed Rust files. The integration lane owns full Rust checks, Clippy, shell compilation and the Windows executable. This lane did not run all personas, the entire unit suite or an installed app.
- For the native build, open a three-page PDF, press End and use Split → Pop Out Reader. Confirm page 3 renders selectable text. Underline across two pages, erase the first mark, reopen and generate an annotation report. Only the second mark should remain. Delete it from the sidebar and use Undo delete to confirm the report contains one copy. In an EPUB, highlight a passage in chapter 3 and check the report and location after reopen.

## Round 12 · EPUB range placement and incomplete native saves

- **Finding 2.** Reader validates the stored EPUB chapter, paragraph positions, UTF-16 offsets and quote before painting. A selection across paragraphs keeps one highlight ID. Erasing either fragment clears the range and leaves neighboring highlights intact. Older chapter-only marks require a unique text match. Ambiguous or invalid locations remain unpainted.
- **Finding 3.** Each page of a split annotation keeps its own native receipt or local draft state through reload. Reader can retry an explicitly rejected page in the original library, document and file. A missing confirmation stays visible for manual review because another save could create a duplicate. Papers keeps draft text and comments visible, disables Capture and skips automatic Matrix updates until the save succeeds.
- **Verification of `704cc44`.** Strict targeted TypeScript checks and 66 focused Node tests passed. Mateo and Arthur each passed both serial Chrome regressions. The tests covered the second occurrence of “same phrase” in chapter 3, a selection across paragraphs, erasure from the second fragment and a two-page underline with only page 2 rejected. The latter checked reload, Papers Capture and retry with the first page already saved. The tests used synthetic files and simulated native commands on loopback port 45784. Windows packaging and the annotation report findings belong to the integration lane.

## Round 13 · Saved annotations in reports

- **Finding 1.** The viewer, Word, Markdown and the Library JSON action now read selected papers directly before filtering, even when the Reader has never opened them. The optional `annotationsOnly` path in `2697e17` skips PDF extraction, smart jumps and EPUB parsing. Reads run one at a time, with cancellation for a multi-paper selection. A failed read or a changed library, document or primary file stops the export.
- **Reconciliation.** In `104d5cd`, `main_doc_detail.ts` and `reader_annotation_changes.ts` validate ownership and file anchors. Matching native IDs and anchors produce one report row with the complete quote, page or chapter, tags and distinct comments. Identical passages with different IDs stay separate. Rejected and unconfirmed overlays stay out of the report. A saved passage can still appear with “Saved in library” so a missing receipt can be checked without a second insert or an inferred link to the draft.
- **Verification.** Strict TypeScript checks passed for the application and changed test files. The focused Node runs passed 69 tests. Mateo passed all three existing export cases. Mateo and Arthur each passed the three new simulated desktop cases in `native_annotation_report.spec.ts`. These exercise a cold report, a synced long quote, a new underline, tag filtering, Word, Markdown, JSON, receipt loss after reload and failed or mismatched reads. Chrome ran serially on loopback port 45804 with synthetic data, external requests blocked and file writes simulated. Rust formatting and scoped whitespace checks passed. The integration lane owns the new Rust test, shell build and Windows executable checks.

## Round 14 · Peer deletions and Papers Capture

- **Findings 1 and 3.** A fresh native read now decides which receipt IDs are live. In `f4b3e57`, `reader_annotation_changes.ts` excludes missing IDs while leaving the Reader overlay and personal comments untouched for recovery. Browser-only backups can still display their local marks. A receipt change during a read invalidates the snapshot. In `qiqqa_annotation_report.ts`, Select All and no tag filter both include untagged papers and passages.
- **Finding 2.** In `ec8f3a6`, Papers reads saved annotations on demand for the displayed paper or pair. It shows quotes and comments separately, keeps local drafts visible without Capture, and offers Retry if verification fails. Capture checks the selected passage against the current native ID, anchor, version, file and text. Save evidence repeats the check while the project write is pending. If the passage has changed, the form keeps the user's edits. No report or Papers read writes back to the Reader.
- **Verification.** Strict TypeScript checks passed for the application and changed tests. The focused Node run passed 72 tests. Mateo passed all seven simulated desktop report and Papers cases plus three native split-selection and eraser regressions. Arthur passed the four new deletion, capture and tag checks plus two browser export checks. The tests used disposable storage, simulated IPC and synthetic PDFs with external requests blocked on loopback port 45804. Scoped whitespace checks passed. Packaging and verification of the Windows executable remain with the integration lane.
