# Quick Word and source-linked writing

Local branch `codex/research-native` for `codex/research-studio`. This lane addresses findings 5 and 6 of the sixth writing review, connects Quick Word to the library and adds document exchange to the browser. Independent review is pending.

## Workflow

- Use **Open Built-In Word** in the command palette or the PDF + Word split. New drafts are empty. Choose Literature synthesis, Research idea or Decision memo for an editable outline. Prompts are editor placeholders. They do not appear in the saved document.
- **Cite** searches the current library, including tags, year and author names. Cited papers are ordered by first use. The small chart shows citations per block and jumps to the first matching occurrence. Repeated uses can be visited individually. The source panel also opens the reader from the main workspace, lists headings and identifies missing or ambiguous keys.
- Choose **References** to preview. For a numbered manuscript, the first use fixes the number and subsequent citations keep it. The numbering convention follows the [IEEE reference instructions](https://procomm.ieee.org/wp-content/uploads/2020/10/TPC-Citation-Style.pdf#page=1) and [UW–Madison Writing Center](https://writing.wisc.edu/handbook/citation/docieee/references/). No style files or translator code are bundled.
- **Open** previews a local DOCX before appending or replacing the draft. External bracketed keys stay literal unless explicitly recognized. Only supported text, headings, lists, quotations, basic paragraph formatting and simple tables are intended for exchange. Keep the original for media, comments, tracked changes, mixed formatting and advanced layout. Browser import selects the main XML part, limits compressed and expanded sizes, checks integrity, rejects document types and does not follow external relationships.
- Desktop export uses the existing native citation renderer. Browser export uses plain author–year or numeric text, identified in the UI. Turning off citation formatting retains editable markers. Neither produces live Word field codes. Generated reference blocks refresh only while intact. A separately authored bibliography is never automatically removed.

## Implementation

| Area | Files |
| --- | --- |
| Editor, outlines and controls | `office_models.ts`, `office_word_pane.ts`, `word_workspace.ts`, `word_outlines.ts`, `word_sources.ts`, `word_import.ts`, `styles/word_workspace.css` |
| First-use numbering and protected text | `word_citation_plan.ts`, `word_citations.ts`, `writing_ranges.ts`, `main_actions.ts`, `main_shortcuts.ts`, `main_tab_incite_expedition.ts`, `qiqqa_incite*.ts` |
| Exchange and windows | `word_browser.ts`, `office_docx.ts`, `word_package.ts`, `ooxml_zip.ts`, `bridge.ts`, `main_workspace.ts`, `split_workspace*.ts`, `split_pane_citnet.ts`, `portal_window.ts`, `vite.config.ts` |
| Native verification | `crates/folio-app/src/engine_word_citations.rs`, `engine_desktop_office.rs`, `engine_desktop_library.rs`, `engine_io_sync.rs`, `crates/folio-store/src/documents.rs`, `cmd_office.rs` and `cmd_publish.rs` |

Quick Word passes precise UTF-16 ranges, labels, keys and document IDs across the desktop bridge. The native renderer checks live key uniqueness within the library, IDs, marker order and text boundaries, then writes the completed file atomically. Quotations, tables and captured examples stay literal. The source chart and export share one citation plan. Changing a selection in another document cannot move this document’s insertion point. Main and popped-out windows use the same revision checks and recovery copies.

## Checks

- `tests/unit/word_browser.test.ts`, `word_citation_plan.test.ts` and `qiqqa_incite_state.test.ts` cover numeric order, generated blocks, literal captures, imported file boundaries, XML, source search and chart grouping. The combined production build, 1,168 frontend tests and 102 targeted browser cases across Mateo and Arthur passed before the final cursor refinement.
- Rust workspace tests passed on Windows, 451 passed and none ignored. Formatting and Clippy with denied warnings passed. An isolated Windows Tauri build using the production frontend exercised native preview, DOCX export and readback, exact Unicode offsets, repeated citations, literal text, table cells and refusal of stale, wrong and absent IDs without replacing the file. The actual WebView opened a blank draft and accepted a decision outline and a manual edit. The smoke test used an isolated test identifier, folders and two test sources. Native file picker interaction, Microsoft Word and LibreOffice were not exercised.
- `e2e/word_citation_plan.spec.ts` checks preview and generated lists, keyboard navigation, the chart, split widths, undo, import cancellation, browser download and reimport, outline placeholders and conflicting pop-out edits after reload.
- The cursor refinement passed all 21 Word cases across Mateo, Samira and Arthur. Imported bare and bracketed keys now stay literal until selected for matching. After that change the production build, 148 targeted unit checks and both browser import reruns passed.
