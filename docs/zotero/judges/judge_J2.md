# Judge J2: Z2 library model and Z8 library follow-ups

Checks run: `npm run test:unit` (762 passed), `cargo test -p folio-store -p folio-sync` (all passed), and a probe script that round-tripped edge cases through `cslToBibtex`/`cslToRis` and back.

| Category | Score |
|---|---|
| A Correctness | 8.0 |
| B Parity | 7.5 |
| C Guardrails and security | 9.3 |
| D Data safety and sync | 7.8 |
| E UX and accessibility | 8.6 |
| F Code quality and tests | 8.8 |

Pass bar not met (every category must be at least 9.5).

## Findings

### Major

1. **Desktop export writes stale titles, authors, years and DOIs.** `crates/folio-citations/src/interchange.rs:95-149` (`apply_csl_json`) writes the stored `csl_json` over the flat fields. But the usual edit path, `update_document_bibliographic_fields` (`engine_desktop_docs.rs:160-201`, called by `persistDocMutation`, `main_shell_actions.ts:175`), changes the flat fields and never touches `csl_json`. Every import sets `csl_json` (`engine_desktop_docs.rs:729`, `engine_desktop_library.rs:174`). So if a user corrects a title or applies a metadata lookup, then exports BibTeX or RIS on desktop (`main_actions.ts:194`), the file has the old value. The TS `reconcileItem` treats the flat fields as the winner; the Rust side does the opposite. **Fix:** in `apply_csl_json`, let non-empty flat title, authors, year, DOI and venue win (the same rule as `reconcileItem`). Better still, have `update_document_bibliographic_fields` patch `csl_json` too. Add an engine test: edit the title, then export.

2. **The desktop exporter loses creator roles and most fields.** `interchange.rs:106-122` maps `author` only. Editors, translators and series editors disappear, and an edited book comes out with no creators at all. Publisher, place, edition, ISBN, full date and the other type fields are dropped too. The browser path (`cslToBibtex`/`cslToRis`) keeps them. So "lossless BibTeX/RIS" holds only in the browser build. **Fix:** have the desktop export call the same mapping as the browser (the TS mapping already passes its tests), or port the role and field mapping to Rust. Add a test with an editor-only book.

3. **CSL-JSON export, the pull URL and citation rendering ignore item data.** `csl_items_core.ts:69-108` (`docToCslItem`) builds items from the flat fields and `extra.bibType`. `applyItemToDoc` sets `bibType` for only 9 types (`csl_item.ts:456-466`); everything else becomes `misc`. Item types, editors, translators and full dates entered in the item editor never reach CSL output. **Fix:** when `isCslItem(doc.csl)`, start from `itemOf(doc, extra)` and add `id`.

4. **Only six creator roles exist.** `csl_item.ts:42-49` defines author, editor, translator, series editor, contributor and reviewed author. There is no book author (`container-author`), director, interviewer, recipient, inventor, composer or illustrator, all of which Zotero has. The probe showed `container-author` and `director` silently dropped by both BibTeX and RIS export. The ledger's "(plus others CSL defines)" is not true. **Fix:** add those roles to `CREATOR_ROLES` and map them: BibLaTeX `bookauthor`, `editora`/`editortype`; RIS `A2`/`A3`/`A4`, or `N1` lines.

5. **"Delete permanently" can fail to reach another device.** `oplog.rs:345` (`ext_op_ready`) holds only `UpsertInkNotebook`. If a device's `opsx-` log arrives before its `ops-` log, `PurgeDocument` is evaluated before the `SoftDeleteDocument`. The guard in `collections.rs:221` sees a document that is not in the trash, skips the purge, and the watermark moves past it for good. The item then sits in the peer's trash. **Fix:** in `ext_op_ready`, hold `PurgeDocument` while the document is missing or not yet trashed, with the same expiry the hold already uses. Add a test where the extension log arrives first.

6. **Purge leaves no tombstone.** `collections.rs:156` deletes the row outright. A late, older `UpsertDocument` from a third device (`oplog.rs:372`, an unconditional upsert) recreates the document as live on that device only. The devices then disagree permanently. **Fix:** record purged ids with their HLC and have `upsert_document` replay skip ids purged at a newer HLC.

### Minor

7. **Collections use whole-record last-writer-wins** (`collections.rs:33-62`). A rename on device B after a trash or move on device A brings the collection back, or undoes the move. **Fix:** keep an HLC per field (name, parent and sort order, deleted) or merge per field.
8. **Cycles from concurrent moves are hidden, not repaired.** `buildCollectionTree` shows both collections at the top level, but `descendantIds` and `collection_subtree` still follow the loop. Trashing one silently trashes its "sibling", and "show items from subcollections" mixes their items. **Fix:** cut the loop in one deterministic place, for example drop the parent link with the lowest HLC, both in the read model and when trashing.
9. **RIS import turns note text into fields.** At `csl_formats.ts:489`, a user note line such as `volume: 99` becomes the volume field and leaves the note (confirmed by the probe). **Fix:** prefix the generated N1 lines (for example `CSL: key: value`) and parse only those.
10. **BibTeX case protection is lost on import.** `{DNA}` becomes `DNA` through `latexToText` at `csl_formats.ts:251`, so re-export loses the protection. **Fix:** keep the braces in title fields, or convert them to CSL `<span class="nocase">`.
11. **The cited-works report says works were checked when the checks failed.** `library_item_pane_links.ts:143` says "`${rep.withDoi}` … were checked" and then "None of the checked works is retracted", even when `rep.checked` is 0. **Fix:** use `rep.checked`. When `failed > 0`, do not show the all-clear sentence.
12. **Rust and TS read an unparsable HLC in opposite directions.** Rust `hlc_wall_ms` returns 0, which counts as "old enough", so `empty_trash` with a cut-off purges the item (`engine_desktop_collections.rs:27-31, 373`). TS (`library_trash.ts`) skips it. **Fix:** treat an unparsable HLC as "now" (keep it) in Rust.
13. **The collections tree is not fully keyboard accessible.** `role="tree"` (`library_tree_ui.ts:174`) has no arrow-key navigation or roving tabindex, and treeitems have no `aria-expanded`. A collection can be nested only by dragging; the menu offers only "Move to top level" (line 359). **Fix:** add a "Move into…" picker and the tree keyboard pattern.
14. **Concurrent marks on two devices can be lost.** "Not duplicates" and "My publications" (`folio_not_duplicates_v1`, `folio_my_publications_v1`) sync as whole-blob suite keys, so marks made on two devices at the same time drop one side. **Fix:** merge as a set union with removal records.
15. **A failed structured-data save on import is not reported.** `library_import.ts:94` calls `update_document_csl` with a no-op reporter. **Fix:** count the failures and report them once.

## What holds up

- Extension ops go to `opsx` logs, and `Unknown` is tolerated.
- Last-writer-wins per membership and relation is correct, and replay in any order converges for them.
- The browser trash persists in IndexedDB, and there is a confirm dialog before purging.
- The retraction check never invents a status: anything not in Crossref is shown as "unchecked".
- The preprint upgrade requires Crossref confirmation and shows a field-by-field review before saving.
- The BibTeX/RIS round-trip tests are meaningful.
