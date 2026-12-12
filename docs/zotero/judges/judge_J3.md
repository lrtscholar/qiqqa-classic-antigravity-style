# Judge J3 — Z4 (citing), Z5 (reader), Z8 items 4 and 6

Checks: the lanes' unit tests (62/62 pass) and `cargo test -p folio-pdf -p folio-citations` (all pass). A scratch probe outside the repo ran `render_csl_items` with the official APA 7, Chicago 18, AMR, SMJ, MLA, Nature and IEEE styles. Citations, year suffixes, "n.d.", locators and DOI links were correct, HTML was escaped, and unknown CSL elements were refused with an error. Poppler renders the exported fixture PDF.

| Category | Score |
|---|---|
| A Correctness | 7.5 |
| B Parity | 7.5 |
| C Guardrails and security | 8.0 |
| D Data safety and sync | 8.5 |
| E UX and accessibility | 8.3 |
| F Code quality and tests | 8.4 |

Verdict: **does not pass** (every category is below 9.5).

## Findings

### Blocker

1. **The CSL item builder ignores the record's own item data.** In `apps/desktop/src/csl_items_core.ts:69-110`, `docToCslItem` rebuilds the item from the flat fields only. It never reads `doc.csl`, the CSL item that `itemOf()` in `csl_item.ts:339` uses. I checked this with a record whose stored type is `chapter` with an editor, publisher and pages: `docToCslItem` returned `article-journal` and dropped the editor, publisher and pages. The BibTeX export wrote `@article … journal=`. This path feeds Create Bibliography, Quick Copy, drag, auto-export, the `/folio/export` pull route (`main_cite.ts:136,252`, `auto_export.ts:62`, `csl_render.ts:87`) and InCite. Books, chapters and theses from Zotero come out wrong, with no warning. **Fix:** build from `itemOf(doc, extra)` and add `id: citeIdOf(doc)`. Export with `cslToBibtex` and `cslToRis` from `csl_formats.ts`.

### Major

2. **HTML injection in the built-in citation path.** `formatInlineCitationCluster` (`office_writer_core.ts:324-345`) puts author names into the output unescaped. Calling it with an author of `Zed<script>x</script>` returned the raw tag. `csl_render.ts:111-112` treats that output as HTML, and it reaches the screen through `rawHtml` in `bibliography_dialog.ts:101` and `cite_output.ts:15,53`. The browser build always uses this path and has no CSP, so a metadata record captured from a web page can run script. **Fix:** escape the output in `renderWithBuiltin`, or make the cluster formatter escape its names.

3. **CAYW timeout handling is wrong.** Rust gives up after 120 s (`cmd_cite.rs:172`), but the picker stays open. In `main_cite.ts:213-221`, `reply()` ignores the `false` that `resolve_cite_request` returns, then copies the text and shows "Sent the citation to your editor." even though the editor already got a 504. Queued pickers use up their 120 s while they wait. **Fix:** close the picker when the request expires. Check the result of `resolve_cite_request`, and if it is false, say "Your editor stopped waiting; the citation was copied".

4. **The annotated PDF export duplicates imported marks.** `buildExportAnnotations` (`reader_annot_pdf_core.ts:368`) writes every Folio annotation, including the ones imported from the same PDF, into a copy of the original bytes (`reader_annot_io.ts:107-113`). Each imported highlight then appears twice, and print with annotations doubles them the same way. **Fix:** record the source key on imported items, then skip them on export (or replace the original `/Annots` entry) and in the print overlay.

5. **InCite falls back to the built-in style without telling the user.** In `qiqqa_incite_popup.ts:117-141`, when CSL rendering fails, `note` is set and then the popup closes straight away, so the user never sees it. **Fix:** show the fallback in a toast through `onCite`'s caller, or keep the popup open showing the error.

6. **Auto-export and the pull route only reach smart collections and tags.** In `main_cite.ts:68-73,232-242`, real collections (now merged from Z2) cannot be targeted. Matrix row 89 promises export "per collection". **Fix:** add a `collection` scope kind that resolves Z2 collection ids and names, including subcollections.

### Minor

7. `crates/folio-citations/src/csl_engine.rs` is exactly 1,000 lines, which breaks the "< 1,000" rule. Move `CLEAN_SHEET_EN_US_LOCALE` and the tests into their own files.
8. Rich-text markup in titles (`<i>`, `<sup>`, `<span class="nocase">`) is passed to hayagriva as literal text. The output shows `First of <i>Two</i>`, and Chicago casing turns it into `<i>two</i>`. Zotero renders it. Convert or strip it before rendering.
9. Errors for unsupported or invalid styles are raw serde paths ("Deserialization error occured at `macro[0]…`"). CSL-M styles (`version="1.1mlz1"`) get no warning (`csl_engine.rs:91`). Warn on any version other than `1.0.x` and add a plain lead-in.
10. **Keymap clashes in the Zotero preset.** `popupInCite` = Ctrl+Shift+Z (`keymap_core.ts:130`) fires inside text fields and calls preventDefault, which blocks Redo. Ctrl+Alt+C (`clipAdd`) equals AltGr+C on Windows, which blocks typing "ć" on a Polish keyboard. `eventToChord` ignores `AltGraph`. **Fix:** add Ctrl+Shift+Z to `RESERVED_CHORDS`, and skip Ctrl+Alt chords when `getModifierState('AltGraph')` is true.
11. The CAYW picker re-renders on every `change` event (`cayw_picker.ts:126-133`). That destroys the field the user just tabbed to, so keyboard users lose focus on each locator, prefix or suffix edit. **Fix:** update the preview in place.
12. `export_annotated_pdf` (`cmd_files.rs:20`) is a sync Tauri command that runs base64 and a full lopdf rewrite on the main thread, so large PDFs freeze the UI. **Fix:** make it `async` and use `spawn_blocking`.
13. The exported Highlight sets `/CA 0.4` on the annotation and also `ca 0.4` inside its appearance stream (`annot_export.rs:443,469`). Viewers that apply `/CA` to the appearance (as the spec says) draw it at about 0.16 opacity. Keep opacity in one place.
14. Small caps are written as `<span class="csl-sc">`. Quick Copy's rich-text clipboard has no stylesheet, so pasting into Word loses the small caps. Use an inline `font-variant` there.
15. Deleting annotations in the sidebar cannot be undone (`reader_side_panel.ts:358`). Colour filter swatches are labelled with hex codes ("Colour #ffd400"); use the colour names (`zoteroColourOf`).
