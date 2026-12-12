# Quick Word and source-linked writing

Local branch `codex/research-native` for `codex/research-studio`. This lane addresses findings 5 and 6 of the sixth writing review and the [first independent Quick Word review](judge-research-word-r1.md). The repairs await independent review.

## Workflow

- Use **Open Built-In Word** in the command palette or the PDF + Word split. New drafts are empty. Choose Literature synthesis, Research idea or Decision memo for an editable outline. Prompts are editor placeholders. They do not appear in the saved document.
- **Cite** searches the current library, including tags, year and author names. Cited papers are ordered by first use. The small chart shows citations per block and jumps to the first matching occurrence. Repeated uses can be visited individually. The source panel also opens the reader from the main workspace, lists headings and identifies missing or ambiguous keys.
- Choose **References** to preview. For a numbered manuscript, the first use fixes the number and subsequent citations keep it. The numbering convention follows the [IEEE reference instructions](https://procomm.ieee.org/wp-content/uploads/2020/10/TPC-Citation-Style.pdf#page=1) and [UW–Madison Writing Center](https://writing.wisc.edu/handbook/citation/docieee/references/). No style files or translator code are bundled.
- **Open** previews a local DOCX before appending or replacing the draft. External bracketed keys stay literal unless explicitly recognized. Only supported text, headings, lists, quotations, basic paragraph formatting and simple tables are intended for exchange. Keep the original for media, comments, tracked changes, mixed formatting and advanced layout. Browser import selects the main XML part, limits compressed and expanded sizes, checks integrity, rejects document types and does not follow external relationships.
- Desktop export uses the existing native citation renderer. Browser export uses plain author–year or numeric text, identified in the UI. Neither produces live Word field codes. Generated reference blocks refresh only while intact. A separately authored bibliography is never automatically removed.
- To exchange editable markers, turn citation formatting off and leave **Markers only** checked. This copy omits verified InCite display labels, including custom locators, and an unchanged generated bibliography when markers remain. To preserve all visible text instead, clear **Markers only** too. When reopening such a verbatim copy, leave matching off. Quick Word cannot infer whether a number beside an external marker was typed by an author.

## First Word review repairs

| Findings | Changes and checks |
| --- | --- |
| 1 and 2 | Quick Word records the actual pre-input selection and moves captures and generated clusters with the same UTF-16 edit. Undo and redo restore ids, keys, locators and literal spans together. A bounded per-field history also covers operations that reset browser undo, such as automatic renumbering. `word_clipboard.ts` recognizes its own last selection by a random clipboard token and exact pasted text. Source metadata stays in memory. Other libraries cannot inherit that selection's ids. |
| 3 | Unmatched imports record bracketed, bare and placeholder spellings independently of surrounding quotes, escapes and code. This includes an appended title. Matched unambiguous markers retain their document ids. Reuse of a key for a different paper raises a warning. |
| 4 and 6 | Browser and native DOCX use multiline table cells. Adjacent runs concatenate directly, paragraphs and explicit breaks produce separate lines, and tabs remain tabs. Titles are separate from headings and filenames. The readers preserve blank paragraphs, surrounding spaces and literal bullets. Only the Folio list style owns a removable bullet prefix. |
| 5, 9 and 10 | Both readers reject malformed XML, duplicate parts, DTDs and documents with no supported text or tables before the replacement preview. Limits are 64 MiB for the file, 12 MiB for expanded document XML, 5,000 blocks and 10,000 cells. Native reads are bounded even if a file grows or a ZIP declares an incorrect length. The native parser caps XML nodes at 250,000. The browser checks element count after parsing. |
| 7 and 8 | Markers-only exchange uses tracked cluster boundaries. InCite stores locator and affix fields separately. The editor, preview and exports use manuscript order and the draft's selected style. Older custom labels that cannot be reconciled with the chosen style require review before formatted export. |

The clipboard transfer preserves complete clusters between Quick Word fields in the same window and library when the platform supports custom clipboard formats. A partial cluster stays literal. History is local to a mounted text field. Changing panes or reopening a document does not retain a session's undo stack.

## Implementation

| Area | Files |
| --- | --- |
| Editor, outlines and controls | `office_models.ts`, `office_word_pane.ts`, `word_workspace.ts`, `word_outlines.ts`, `word_sources.ts`, `word_import.ts`, `styles/word_workspace.css` |
| First-use numbering and protected text | `word_citation_plan.ts`, `word_citations.ts`, `writing_ranges.ts`, `main_actions.ts`, `main_shortcuts.ts`, `main_tab_incite_expedition.ts`, `qiqqa_incite*.ts` |
| Exchange and windows | `word_browser.ts`, `office_docx.ts`, `word_package.ts`, `ooxml_zip.ts`, `bridge.ts`, `main_workspace.ts`, `split_workspace*.ts`, `split_pane_citnet.ts`, `portal_window.ts`, `vite.config.ts` |
| Native verification | `crates/folio-office/src/docx_import.rs`, `crates/folio-office/src/lib.rs`, `crates/folio-app/src/engine_word_citations.rs`, `engine_desktop_office.rs`, `engine_desktop_library.rs`, `engine_io_sync.rs`, `crates/folio-store/src/documents.rs`, `cmd_office.rs` and `cmd_publish.rs` |

Quick Word passes precise UTF-16 ranges, labels, keys and document IDs across the desktop bridge. The native renderer checks live key uniqueness within the library, IDs, marker order and text boundaries, then writes the completed file atomically. Quotations, tables and captured examples stay literal. The source chart and export share one citation plan. Changing a selection in another document cannot move this document’s insertion point. Main and popped-out windows use the same revision checks and recovery copies.

## First review repair checks

- The production build passed TypeScript and Vite checks. Vite also reported the existing mixed static and dynamic imports of `main_library_actions.ts`.
- All 1,198 frontend unit tests passed, including six new checks in `tests/unit/word_roundtrip.test.ts`. An earlier default run passed in 12.17 seconds. Two default runs overlapping other builds timed out in the unrelated journal index warm-up test at 5,079 and 5,051 ms. That test passed by itself in 3,053 ms. The complete four-worker run passed in 27.80 seconds with journal p95 slices of 6.0 ms and first keystrokes of 0.165 and 0.333 ms. The final default run passed in 15.77 seconds with journal p95 slices of 7.4 ms and first keystrokes of 0.040 and 0.046 ms. No timing threshold or journal code changed.
- Seven `folio-office` tests and four `folio-app engine_word_citations` tests passed offline with the locked dependencies. Formatting and all-target Clippy with denied warnings passed for both crates. The desktop command test used an oversized temporary file. The codec tests compared two consecutive DOCX cycles, including blank and distinct titles, empty blocks, multiline table cells and visible bullet characters. The repair checks did not launch Tauri, Word or LibreOffice.
- Chrome ran `e2e/word_citation_plan.spec.ts` and `e2e/word_roundtrip.spec.ts` serially against the production bundle on loopback port 45732. All 34 cases passed in 3.0 minutes across Mateo and Arthur. The ten new cases per layout inspect saved origins, keyboard undo and redo, native copy/cut/paste, the import preview, table edits, reordered references and downloaded XML. An earlier run passed 33 of 34 because the clipboard test could copy from the old field before draft replacement finished. The test now waits for the imported value before copying.

## Earlier checks

- `tests/unit/word_browser.test.ts`, `word_citation_plan.test.ts` and `qiqqa_incite_state.test.ts` cover numeric order, generated blocks, literal captures, imported file boundaries, XML, source search and chart grouping. The combined production build, 1,168 frontend tests and 102 targeted browser cases across Mateo and Arthur passed before the final cursor refinement.
- Rust workspace tests passed on Windows, 451 passed and none ignored. Formatting and Clippy with denied warnings passed. An isolated Windows Tauri build using the production frontend exercised native preview, DOCX export and readback, exact Unicode offsets, repeated citations, literal text, table cells and refusal of stale, wrong and absent IDs without replacing the file. The actual WebView opened a blank draft and accepted a decision outline and a manual edit. The smoke test used an isolated test identifier, folders and two test sources. Native file picker interaction, Microsoft Word and LibreOffice were not exercised.
- `e2e/word_citation_plan.spec.ts` checks preview and generated lists, keyboard navigation, the chart, split widths, undo, import cancellation, browser download and reimport, outline placeholders and conflicting pop-out edits after reload.
- The cursor refinement passed all 21 Word cases across Mateo, Samira and Arthur. Imported bare and bracketed keys now stay literal until selected for matching. After that change the production build, 148 targeted unit checks and both browser import reruns passed.
