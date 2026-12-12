# Judge J2r2: Z2 library model and Z8 library follow-ups (round 2)

Checks run: `cargo test -p folio-citations -p folio-store -p folio-sync` (45 + 24 + 47 passed), unit tests `csl_item`, `csl_roles_nocase`, `library_fix_round1`, `library_model`, `csl_render` (33 passed), and probes (in /tmp) through `bibtexFieldsToCsl`/`cslToBibtex`/`cslToRis`.

## Round-1 findings

| # | Status | Evidence |
|---|---|---|
| 1 Stale desktop export | Fixed | `engine_desktop_docs.rs:196-201` patches `csl_json`; exports use `csl_item_for_record` (flat fields win) |
| 2 Desktop exporter lost roles and fields | Fixed | `csl_export.rs` ports the TS mapping; `export_library_bibtex`/`_ris` call `csl_to_bibtex`/`csl_to_ris` |
| 3 `docToCslItem` ignored item data | Fixed (by F3) | `csl_items_core.ts:78` starts from `itemOf` when `isCslItem(doc.csl)` |
| 4 Six creator roles | Fixed | 27 roles; editora/b/c + `editor?type`, RIS A2–A4 and `CSL:` lines |
| 5 Purge arriving before trash | Fixed | `oplog.rs:388-411` `purge_ready`; tests in `tests_purge.rs` |
| 6 No purge tombstone | Fixed | `purged_documents`; `oplog.rs:428-435` skips older upserts |
| 7 Whole-record collection LWW | Fixed | `collections.rs:36-118`, per-field clocks |
| 8 Cycles hidden not repaired | Fixed | `list_collections` cuts loops deterministically (`collections.rs:166-190`) |
| 9 RIS notes read as fields | Fixed | `CSL: ` prefix |
| 10 Case protection lost | Fixed | nocase spans in and out (TS and Rust) |
| 11 Cited-works report | Fixed | `retraction_cited.ts:99-115` uses `rep.checked` |
| 12 Unparsable HLC | Fixed | Rust reads as now |
| 13 Tree keyboard | Fixed (mostly) | roving tabindex, arrows, F2, Delete, Shift+F10, "Move to…" picker; see 6 below |
| 14 Marks as whole blobs | Fixed | `SetLibraryMark` op, per-key LWW; see 4 below |
| 15 Import step failure silent | Fixed | `library_import_core.ts` `incomplete` |

## Scores

| Category | Score |
|---|---|
| A Correctness | 8.9 |
| B Parity | 8.8 |
| C Guardrails and security | 9.1 |
| D Data safety and sync | 9.0 |
| E UX and accessibility | 9.3 |
| F Code quality and tests | 9.0 |

Pass bar not met.

## Findings

### Major

1. **BibTeX export does not escape LaTeX special characters, and import strips the escapes.** `csl_formats.ts:229` (`field`) and `csl_export.rs:653-658` (`bib_text`) write values raw. A probe: `title = {Profit \& loss: 50\% of \textit{E. coli}}` imports as `Profit & loss: 50% of E. coli` and exports as `title = {Profit & loss: 50% of E. coli}`. A bare `&` stops LaTeX ("Misplaced alignment tab"), and `%` comments out the rest of the `.bbl` line. So a Zotero `.bib` that goes through Folio no longer compiles. `\textit{}` is lost too, where it should become CSL `<i>`. Zotero escapes `& % $ # _ { } ~ ^ \` and maps `<i>`/`<b>`/`<sup>`/`<sub>` to `\textit` and the like. **Fix:** in both exporters, escape the specials outside nocase groups and map CSL rich text to LaTeX commands. On import, turn `\textit`/`\emph`/`\textbf` into `<i>`/`<b>`. Add a round-trip test with `&`, `%`, `_` and italics.

2. **Other CSL rich-text markup leaks into BibTeX and RIS.** `nocaseToBraces` (`csl_formats.ts:176-177`) and `bib_text` replace every `</span>` with `}`. With the probe title `<span style="font-variant:small-caps;">Caps</span>`, the export wrote `<span style="font-variant:small-caps;">Caps {DNA}`: the opening tag stays as literal text, and the brace balancing drops the `}`. RIS `TI` lines keep `<i>…</i>` (only nocase is stripped, `csl_formats.ts:486`). **Fix:** parse the markup (Rust already has `csl_rich_text.rs`) and do not replace strings. Strip every tag in RIS and plain text.

3. **Replayed document upserts and soft deletes still ignore the new change clock.** `oplog.rs:436-443` applies `UpsertDocument` and `SoftDeleteDocument` unconditionally. `soft_delete_document` (`documents.rs:272`) and `upsert_document` overwrite `deleted_hlc`. Suppose an older edit from a late-arriving device log is replayed after a newer local trash. The record comes back live on this device, but stays trashed on a device that read both in one sorted pass. A late soft delete also re-trashes a record edited later. Only purge got LWW in round 1. **Fix:** skip an upsert or soft delete whose HLC is older than `document_change_hlc(doc_id)`. Add a test with both arrival orders across two passes.

### Minor

4. **Marks from older builds all move into the first vault library that opens.** `library_marks.ts:72-83` sends every local pair and id to `native.libraryId` and then clears local storage. The local keys are not per library. Marks for records in a second library land in the wrong library's table and are gone for the right one. **Fix:** move only the keys whose records belong to this library, and keep the rest locally until their library opens.

5. **Files over the 1,000-line guardrail.** The new `crates/folio-citations/src/csl_export.rs` has 1,169 lines. `crates/folio-model/src/lib.rs` has grown to 1,190 (it was 1,139 before the fix round). **Fix:** move the tests to `csl_export_tests.rs`, split RIS from BibTeX, and move the op enum tests out of `folio-model`.

6. **Tree semantics gaps.** The section labels "Saved searches" and "Views" and the empty-state text are `<li role="none">` with text directly inside `role="tree"` (`library_tree_ui.ts:180-188`), which leaves text outside any treeitem. Rows use `aria-current` where a tree expects `aria-selected`. The "Move to…" picker is a `listbox` of buttons with no `aria-selected` and every option in the tab order (`library_tree_ui.ts:300-330`). There is no e2e test for the keyboard path. **Fix:** use `role="group"` with `aria-label` for the sections (or headings outside the tree), set `aria-selected` on the active row, use roving tabindex in the picker, and add a Playwright keyboard test.

7. **A held purge holds its whole extension log back.** `oplog.rs:299-307` holds the log, so a purge whose record is missing (for example, purged here by an older build that kept no tombstone) delays every later collection, mark and relation op from that device until the hold expires (20 passes or 7 days). **Fix:** hold only the purge op, or treat "missing and core log caught up" as ready (it already is) and log the wait.

## What holds up

- The per-field collection clocks and the loop cut are a deterministic read over pure last-writer-wins storage.
- The purge tombstone and change clock keep a record that was restored after the purge.
- The Rust exporter now matches the browser mapping, and every role round-trips.
