# Judge J3r2: round 2 for Z4 (citing), Z5 (reader), Z8 items 4 and 6

Checks run: 11 lane unit files (73 tests, all pass) and `cargo test -p folio-citations -p folio-pdf` (all pass). A probe outside the repo (`/tmp/j3r2`) ran `render_csl_items` with the official APA 7, APA 6, Chicago 18 author-date, AMR, MLA 9, IEEE, AMA, APSA and Elsevier Harvard styles.

| Category | R1 | R2 |
|---|---|---|
| A Correctness | 7.5 | 8.8 |
| B Parity | 7.5 | 8.3 |
| C Guardrails and security | 8.0 | 9.2 |
| D Data safety and sync | 8.5 | 9.0 |
| E UX and accessibility | 8.3 | 8.8 |
| F Code quality and tests | 8.4 | 9.0 |

Verdict: **does not pass**. Every category is still below 9.5.

## Round-1 findings

| # | Status | Evidence |
|---|---|---|
| 1 CSL items ignored `doc.csl` | Fixed | `csl_items_core.ts:77-108` builds from `itemOf()`. Exports go through `cslToBibtex`/`cslToRis`. The chapter test gives `@incollection`, editor and `A2`. |
| 2 HTML injection | Fixed | `office_writer_core.ts:330-348` escapes names, years and keys. A hostile author and title come out escaped through hayagriva too (probe). |
| 3 CAYW timeout | Fixed | The picker closes at 115 s (`cayw_picker.ts:174-182`) and the result of `resolve_cite_request` is honoured (`main_cite.ts:301-305`). The time limit starts when the picker is shown (`cmd_cite.rs:175-206`). |
| 4 Export doubled imports | Fixed (export); print only partly fixed | `planAnnotatedExport` plus `write_annotations_replacing`. See Minor 4 for print. |
| 5 InCite silent fallback | Fixed | `qiqqa_incite_popup.ts:111-130`: the error is shown with role=alert and a fallback button. |
| 6 No collection scope | Fixed | There is a `collection` scope with subcollections, and `findCollectionByRef` accepts an id, a name or a path. |
| 7 1,000-line file | Fixed | `csl_engine.rs` now has 513 lines. |
| 8 Rich text in titles | **Partly fixed** | The tags now render, but case transforms corrupt the text. See Major 1. |
| 9 Raw serde errors, CSL-M | Fixed | Errors start with a plain sentence, and CSL-M styles get a warning (probe). |
| 10 Key clashes | Fixed | `keymap_core.ts:235,252-257`, used at `main_shortcuts.ts:218`. |
| 11 CAYW focus loss | Fixed | `refreshPreview` updates the preview without re-rendering the form. |
| 12 Sync PDF export | Fixed | The command is async and uses `spawn_blocking` with progress events (`cmd_files.rs:27-56`). |
| 13 Double opacity | Fixed | `highlight_opacity_is_set_once` passes. |
| 14 Small caps lost on paste | Fixed | `clipboardHtml` adds an inline font-variant (`csl_render.ts:140-143`). |
| 15 Delete has no undo; hex swatch labels | Fixed | Undo delete is in place (`reader_side_panel.ts:361-378`) and swatches use `colourNameOf`. |

## Findings

### Major

1. **Case transforms change the capitalisation inside rich text.** `csl_rich_text.rs` replaces the tags with private-use marks before hayagriva runs. Under a title or sentence-case transform, the first letter after a mark gets lowercased. Probe results:
   - Chicago 18 and MLA turn `First of <i>Two</i>` into `First of <i>two</i>` (the round-1 symptom is unchanged).
   - `H<sub>2</sub>O` becomes `H<sub>2</sub>o`.
   - `<sc>Nasa</sc>` becomes `nasa`.
   - The APA 7 and APA 6 container title `Strategic <i>Management</i> Journal` becomes `Strategic <i>management</i> Journal`.
   - Nested italics are not flipped: `<i>Strategic <i>management</i> Journal</i>`.

   Species names (`<i>Escherichia coli</i>`) and chemical formulas will come out wrong in the most-used styles. `renders_rich_text_in_titles` (`csl_engine_tests.rs:332`) uses a test style with no case transform, which is why the bug was missed.

   **Fix:** after rendering, put back the original case of each letter that sits right after a mark, since title case never lowercases. Flip nested `<i>` to normal style. Add tests with Chicago and APA, where the text-case transforms run.

2. **The engine writes wrong punctuation and disambiguation in common styles.** These are hayagriva quirks, but they reach the user's bibliography. citeproc-js, which Zotero uses, gets each of them right:
   - Elsevier Harvard writes `[WWW Document]..` and `324–338.. https://doi…`.
   - Chicago 18 writes `SMJ,.` for a dated article that has no volume or pages (for example, online-first papers).
   - MLA 9 writes `(Smith; Smith, “Second of Two”)` where it should write `(Smith, “First of Two”; …)`.
   - Chicago and APSA write `Past, Present, And Future`.

   **Fix:** add a punctuation clean-up pass after rendering in `csl_engine.rs`. It should remove duplicate periods and a comma before a period, and leave URLs and DOIs alone. Add regression tests with these styles. Report the disambiguation bug upstream, or note it in the style manager.

### Minor

3. **Pull export and CAYW for LaTeX and Pandoc users.** The model is sound: the extension keeps its own token, and scripts need the API switched on and the API token. The 403 and 401 messages say exactly what to do. The workflow still has gaps:
   - `cite_settings_ui.ts:286-298` shows the curl examples whether or not the API is on. It does not show the API's state, and the user cannot switch it on from there.
   - There is no "Copy pull URL" for a chosen collection. Better BibTeX offers "Download export…" for this.
   - With `?token=`, the URL ends up in `\addbibresource[location=remote]{…}` lines, Makefiles and editor configs that people commit to git or Overleaf. Nothing warns about this.
   - The settings do not mention that auto-export needs no token.

   **Fix:** show the API's status and an on/off switch in this section. Add a URL builder per collection. Add one sentence advising the header (or an environment variable) for shared files.

4. **Print ignores edits and deletions of imported marks.** `printWithAnnotations` (`reader_annot_io.ts:173-178`) leaves imports out of the overlay. The pages are drawn by PDF.js with annotations on (`pdf_reader.ts:192`, default `annotationMode`). So a deleted import still prints, an edited one prints as the original, and the user is not told. **Fix:** when `importedOriginals(extra)` has edited or gone keys, render with `annotationMode: DISABLE` and draw every Folio mark, or at least say in the toast that the print shows the PDF's version.

5. **Removing originals leaves orphans.** `remove_from_pages` (`annot_export.rs:549-581`) removes only the listed refs. The removed annotation's `/Popup` and any `/IRT` replies stay in `/Annots`. **Fix:** also drop annotations whose `/Parent` or `/IRT` points at a removed ref.

6. **Auto-export does not write atomically.** `write_text_file` (`cmd_files.rs:59-62`) calls `fs::write`, so biber or latexmk can read a half-written `.bib` file while an export runs. **Fix:** write to a temporary file in the same folder, then rename it over the target.

7. **The InCite popup has accessibility problems** (Z8). In `qiqqa_incite_popup.ts:70-104`:
   - There is no `role="dialog"`, `aria-modal` or accessible name.
   - The title hard-codes "(Ctrl+Shift+Z)", which is wrong when the user changes the keymap.
   - "Insert Selected Citation" and the title are in title case.
   - The result rows are clickable `div`s with inline styles and no option role.

   **Fix:** follow the CAYW picker's combobox and listbox pattern and take the chord label from `chordLabel`.

8. **Some CAYW formats are missing.** The picker does not offer `formatted-citation`, `formatted-bibliography`, `json` or `selected=1` (`cayw_core.ts:5`). Better BibTeX users in Scrivener and Word scripts rely on these. **Fix:** add the two formatted outputs using `renderCitations`.

Not changed since round 1, no new problems: the retraction banner in the reader, the Zotero palette, the manuscript scan and the linter.
