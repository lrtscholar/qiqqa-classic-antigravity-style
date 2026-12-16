# Quick Word and source-linked writing

Local branch `codex/research-native` for `codex/research-studio`. This lane covers findings 5 and 6 of the sixth writing review, the [first](judge-research-word-r1.md), [second](judge-research-word-r2.md), [third](judge-research-word-r3.md), [fourth](judge-research-word-r4.md), [fifth](judge-research-word-r5.md), [sixth](judge-research-word-r6.md), [seventh](judge-research-word-r7.md), [eighth](judge-research-word-r8.md) and [ninth](judge-research-word-r9.md) Quick Word reviews, and the Quick Word paths in findings 4 and 7 of the eighth Project Writing review. The latest repairs await independent review.

## Workflow

- Use **Open Built-In Word** in the command palette or the PDF + Word split. New drafts are empty. Choose Literature synthesis, Research idea or Decision memo for an editable outline. Prompts are editor placeholders. They do not appear in the saved document.
- **Cite** searches the current library, including tags, year and author names. Cited papers are ordered by first use. The small chart shows citations per block and jumps to the first matching occurrence. Repeated uses can be visited individually. The source panel also opens the reader from the main workspace, lists headings and identifies missing or ambiguous keys.
- Choose **References** to preview. For a numbered manuscript, the first use fixes the number and subsequent citations keep it. The numbering convention follows the [IEEE reference instructions](https://procomm.ieee.org/wp-content/uploads/2020/10/TPC-Citation-Style.pdf#page=1) and [UW–Madison Writing Center](https://writing.wisc.edu/handbook/citation/docieee/references/). No style files or translator code are bundled.
- **Open** previews a local DOCX before appending or replacing the draft. External bracketed keys stay literal unless explicitly recognized. Only supported text, headings, lists, quotations, basic paragraph formatting and simple tables are intended for exchange. Keep the original for media, comments, tracked changes, mixed formatting and advanced layout. Browser import selects the main XML part, limits compressed and expanded sizes, checks integrity, rejects document types and does not follow external relationships.
- Desktop export uses the existing native citation renderer. Browser export uses plain author–year or numeric text, identified in the UI. Neither produces live Word field codes. Generated reference blocks refresh only while intact. A separately authored bibliography is never automatically removed.
- To exchange editable markers, turn citation formatting off and leave **Markers only** checked. This copy omits verified InCite display labels, including custom locators, and an unchanged generated bibliography when markers remain. To preserve all visible text instead, clear **Markers only** too. When reopening such a verbatim copy, leave matching off. Quick Word cannot infer whether a number beside an external marker was typed by an author.
- Choose **Cited → Edit citation** to change a locator or affix. For a repeated source, jump to the desired occurrence first. Hand-editing a generated label or its separator pauses formatted export. Select **to check** in the footer, then **Review label**. Check the saved fields against the current text before applying them, or keep the exact passage as literal text.
- If a key now identifies another paper, review the source titles. Restore the saved source under its current unique key or explicitly accept the current key owner. If the original match was ambiguous, making the key unique still requires review. Choose **Use current key owner** or **Keep as literal text**. Text inside quotation marks or captured ranges stays literal. Removing quotation marks from a previously cited passage rechecks the saved paper.
- **Annotation Report → Export to Word** writes a separate DOCX of the selected text. It leaves the Quick Word draft unchanged. The export includes requested comments, abstracts, visible box text, ink counts, highlights and BibTeX. Use Print / Save PDF for snapshots.

## Tenth Word review follow-up

The independent review passed the documented scope with one minor finding. **Done.** Identical hand-edited labels in the same block now have distinct occurrence numbers in the review controls. The dialog shows the surrounding sentence and highlights the selected label. `wordOccurrence` counts a damaged label by its saved key and verified position alongside visible spellings. The parser continues to mask the entire edited label. Citation resolution and export behavior are unchanged.

All 85 focused Node tests passed serially across the four Word suites. Two new `word_roundtrip.test.ts` cases cover changing both page labels by hand, keeping one literal and restoring the other in either order, and showing context without counting an affix as another marker. This follow-up used no browser or build.

## Ninth Word review repairs

| Finding | Repair and verification path |
| --- | --- |
| 1 | **Done.** In Quick Word, import a literal example and append an identical citation with an inside or outside page locator. Numbered References and the downloaded document now agree on the first and second papers. A document with only one active use retains its bibliography. The export copy compares the block, projected UTF-16 position, source IDs, key order and locator fields of every occurrence before either exporter can save it. A mismatch or an incomplete conversion pauses formatted export. |
| 2 | **Done.** Review can keep the first occurrence literal and link the second, or make the decisions in reverse. Explicit formatting, review and Cite insertions use the exact chosen ranges. Neighboring literal passages and source records shift only by the length of earlier edits. A partially intersected source blocks the replacement. Typing and bulk text edits still use the existing occurrence tracking. |
| 3 | **Done.** Duplicate review controls include the occurrence number and count for that key in the block. Counts include previously reviewed literal text. The review dialog shows surrounding prose and highlights the selected marker. |

## Ninth review checks

- Source commits `e92894c` and `1e6791b` passed targeted TypeScript diagnostics on the five changed source files. All 85 serial Node tests passed across the four Word suites and `vite_layers`. The added checks cover 160 review permutations, including changes between author–year and numbered labels, and 20 comparisons between preview and converted DOCX XML. They also cover an overlapping source, wrong IDs, shifted and missing occurrences, repeated Cite insertions and preserved surrounding prose.
- Chrome passed all 14 new Mateo and Arthur cases in `e2e/word_integrity.spec.ts` at `127.0.0.1:45874`. They checked downloaded XML, the saved draft, the References preview, both decision orders, highlighted context, occurrence-specific button names and the review dialog accessibility audit. An earlier Mateo run also passed the prior third-occurrence and competing-possessive cases. The checks used a local development server, synthetic documents and an in-memory clipboard with outside requests blocked. No native app, external word processor or production build was used.

## Eighth Word review repairs

| Finding | Repair and verification path |
| --- | --- |
| 1 | **Done.** In Quick Word, import an example with matching off, then type a real citation using the same key. Swap the sentences while adding or removing a third occurrence. The original citation still supplies the reference and the example stays literal through undo, redo and export. `writing_ranges.ts` compares each passage even when the counts differ, including words after abbreviated page locators. If the same occurrence could be either live or literal, formatted export pauses for review. `word_review.ts` lets the author resolve identical markers independently. Writer uses the same comparison for imported text. |
| 2 | **Done.** In a quoted instruction, type a measurement, a marker and a trial number before adding a closing straight quote. `word_citation_plan.ts` rechecks the provisional citation even if the editor already saved its paper ID. Review the passage and choose **Keep as literal text** or **Use current key owner**. The original identity remains available if the key has changed. `word_review.ts` and `writing_markers.ts` keep explicit approval with the reviewed occurrence. A lone chapter number still closes a quotation. |

## Eighth review checks

- Source commits `b6a8cc2` and `f280abf` and test commit `aad1103` passed TypeScript and all 192 serial Node 22.24.0 tests across 15 focused Word, writing, InCite and layer suites. `word_roundtrip.test.ts` covers incremental entry, individual review, repeated keys, key ownership, page numbers, history and DOCX XML.
- The first Chrome run passed all 16 selected Mateo and Arthur cases. The final run of `e2e/word_integrity.spec.ts` included accepting one ambiguous duplicate and keeping the other literal. Eleven of 12 cases passed immediately. The earlier quotation reorder case on Mateo hit the eight-second app startup timeout before reaching Word. Both isolated reruns passed without changing timeouts or assertions.
- In-memory checks passed 384 Quick Word and 192 Writer insertion and removal cases, plus 480 quotation entry cases across typing chunk sizes, measurements, locators, soft breaks and definite closing marks. These checks used disposable data, a loopback Vite development server on port 45817 and mocked clipboard access. No native app, OS clipboard or production build was used. Surrounding prose is still compared within a bounded range, so repeated passages can require individual review.

## Seventh Word review repairs

| Finding | Repair and verification path |
| --- | --- |
| 1 | **Done.** After choosing **Keep as literal text** or importing with matching off, swap two sentences in a single paragraph replacement. Undo, redo and export with numbering. The example stays literal even if its key now belongs to another paper. `writing_ranges.ts` uses the surrounding prose to follow repeated keys, including a shared opening or ending. Indistinguishable examples stay protected. Fully replaced source prose loses its attribution. Writer keeps moved DOCX markers available for **Match selected Word citations**. Unmatched TeX citation lists also remain protected during Inspector renames. |
| 2 | **Done.** `writing_markers.ts` checks all plausible closing marks before accepting an inch mark as the end of a quotation. A period inside a locator or between sentences can no longer end the check early. Quick Word requires review before formatting an uncertain marker. Writer asks before matching it. Keep the example literal or decline the prompt and the next genuine citation receives number one. A lone chapter number still closes an ordinary quotation. `writing_citations.ts` and the range tracker share the marker and locator grammar. |

## Seventh review checks

- Source commits `da5666b` and `ea1c43d` and tests in `cb38082` passed TypeScript and all 188 tests across 15 focused Word, writing, InCite and Vite layer suites serially under Node 22.24.0. The regression cases in `word_roundtrip.test.ts` and `word_integrity.test.ts` include key reassignment, literal and live duplicates, selection history, import without matching, review, later explicit matching and downloaded document XML.
- The final serial Chrome run passed all 20 targeted cases in `e2e/word_integrity.spec.ts` on the Mateo and Arthur layouts. It used a Vite development server on loopback port 45817, isolated browser contexts, synthetic documents, blocked external requests and an in-memory clipboard. No OS clipboard, native apps or production build were used in this round.
- Additional in-memory probes passed 4,320 Quick Word sentence permutations, 216 unmatched import and rename cases, 48 Writer moves and 216 quotation cases. The checks covered bare, grouped and placeholder spellings, locators, paragraph breaks and several measurements. The occurrence comparison still uses bounded surrounding text. The repair covers a single replacement in a field. Independent delete and retype operations have no shared edit history to identify the moved passage.

## Sixth Word review repairs

| Finding | Repair and verification path |
| --- | --- |
| 1 | **Done.** `writing_ranges.ts` checks the prose around repeated keys and their position inside or outside a quotation. Move a sentence containing a live citation across a quoted copy of the same key. The citation keeps its saved or unresolved identity through undo, redo and transfer. Two different sources with the same key keep their respective page numbers. If the passages cannot be distinguished, the changed markers require review. |
| 2 | **Done.** The quote scanner retains competing apostrophes. In “The term ‘Results’ in [@key] reflects the reviewers’ concerns,” Writer asks before matching the marker. Quick Word shows the passage and proposed source in **Review citation**. Choose **Use current key owner** or **Keep as literal text** before formatted export. An ordinary quoted heading with a single closing mark leaves the following citation active. Matching and review use `office_writer.ts`, `word_citation_plan.ts` and `word_review.ts`. |
| 3 | **Done.** A possible inch mark inside a straight quotation stays provisional while the scanner checks for a closing mark. One or several measurements can precede a quoted example across paragraphs. The following citation stays active. An ordinary quotation ending with a chapter number still closes at that number. |

## Sixth review checks

- The new cases in `word_integrity.test.ts` and `word_roundtrip.test.ts` cover reordered and indistinguishable occurrences, distinct source pages, competing apostrophes, measurements, confirmation, literal retention, blocked export and DOCX XML. All 180 tests across 14 focused Word, writing and InCite suites passed serially under Node 22.24.0.
- Additional in-memory checks passed 1,920 sentence reorderings and 672 quotation and measurement cases. They included straight and curly quotes, CJK quotation marks, inline code, TeX, math, bare keys, page locators, LF and CRLF. No reordered live occurrence silently acquired the new owner.
- `e2e/word_integrity.spec.ts` adds a browser case for each finding. Browser and build checks are coordinated separately. This lane used synthetic records, left the OS clipboard alone and ran no native software. Matching uses bounded surrounding text and punctuation. Indistinguishable passages can require manual review.

## Fifth Word review repairs

| Finding | Repair and verification path |
| --- | --- |
| 1 | **Done.** `writing_ranges.ts`, `writing_citations.ts`, `word_citation_plan.ts` and `word_transfer.ts` agree on punctuation when a citation moves. In `See @key: a study`, the colon remains prose. The keys in `@key:2025`, `[@key:]` and `[@key:, p. 5]` keep their colons. Revising a paragraph, temporarily quoting it or undoing and redoing the revision retains the saved or unresolved source. If the key changes hands, formatted export still requires review. |
| 2 | **Done.** A plural possessive within a single quotation can precede the closing mark by several paragraphs. Writer, Project Writing and Quick Word keep the enclosed example out of matching, renames and references. When a possible possessive is the only closing mark, **Match selected Word citations** in Writer shows the passage and proposed paper for a citation in the following sentence. Choose **Cancel** to leave that marker literal. The prompt is in `office_writer.ts` and matching is in `office_docx.ts`. |
| 3 | **Done.** A straight double quote following a digit can close an existing quotation. It cannot open one. Citations following both 12" and 24" measurements reach the bibliography, and a quoted example ending in a chapter number stays literal. |

## Fifth review checks

- Node 22.24.0 passed all 174 tests serially across the four Word suites, nine `research_writing*` suites and `qiqqa_incite_state.test.ts`. The new regressions in `word_integrity.test.ts` and `word_roundtrip.test.ts` cover source IDs, undo and redo, review, blocked exports, selected Word matches and DOCX XML.
- An in-memory probe passed 1,728 revision cases for saved and unresolved owners across bare, grouped, placeholder, locator and emphasized spellings. It checked Quick Word and the shared Writer and Project binding path for supported markers.
- The integration run passed all five new `e2e/word_integrity.spec.ts` cases on the Mateo and Arthur production layouts, including confirmation and cancellation. This repair used synthetic data and did not access the OS clipboard, run native software or modify Rust. Quote detection is a punctuation heuristic. The manuscript text remains editable when an author needs to clarify a boundary.

## Fourth Word review repairs

| Finding | Repair and verification path |
| --- | --- |
| 1 | **Done.** `word_transfer.ts` carries the saved paper, PDF and page through a quoted passage split into Word paragraphs. Removing the opening quote after a key changes hands immediately raises a warning. Replacing the second paragraph with a revised page keeps that warning. Restoring the saved paper uses the new page on the original file. Previously uncited examples beside that marker stay literal. |
| 2 | **Done.** `word_citation_plan.ts` records an unresolved ID for ambiguous markers, including each member of a partly matched group. `word_review.ts` requires a deliberate choice before a newly unique owner can appear in a formatted document. Review keeps the author's delimiters. When converting a placeholder before an independent page number, it uses a spaced marker such as `[ @key ]` to keep the page outside the citation. |
| 3 | **Done.** `office_docx.ts` checks the entire imported manuscript before **Match selected Word citations** unlocks any selected token. A quotation can span several imported paragraphs. Selecting the whole draft or just the second paragraph preserves quoted examples and Word quotation blocks in both DOCX exports. |
| 4 | **Done.** `writing_citations.ts`, `word_citation_plan.ts` and `research_bus_core.ts` share the list of TeX citation commands the Inspector can rename. With matching off, Quick Word preserves the entire imported call, including optional arguments and comma-separated keys. This works for both append and replace. |
| 5 | **Done.** `word_citation_plan.ts` and `office_word_pane.ts` use document-wide ranges for verbatim environments and fenced code. Source counts, insertion, Inspector renames, InCite, browser export and the detached copy sent to native export use the same paragraph offsets. Two separate quoted instructions naming the opening and closing commands leave the prose between them active. |
| 6 | **Done.** `writing_citations.ts` masks complete verbatim examples before pairing quotation marks. It reads optional `\Verb` arguments and leaves neighboring placeholders available. `research_writing.ts`, `office_writer_core.ts` and `office_docx.ts` apply the same ranges to previews and exports. |
| 7 | **Done.** `e2e/word_integrity.spec.ts` polls the saved block text safely while the first draft is still being created. |

## Fourth review checks

- Local commits `01f5c1e` and `b029f29` contain the repairs and regressions. All 1,340 Node 22.24.0 frontend tests passed serially with zero skips or cancellations, including the expanded `tests/unit/word_integrity.test.ts` suite. TypeScript and the Vite production build passed. The shell-core file measures 491,163 bytes. Vite reported the existing mixed static and dynamic import of `main_library_actions.ts`. The license check passed all 55 shipped npm packages.
- Headless Chrome passed all 88 eligible cases in `word_citation_plan.spec.ts`, `word_integrity.spec.ts` and `word_roundtrip.spec.ts` on the production build at `01f5c1e`. Mateo and Arthur ran serially on loopback port 45708. All 12 repeat runs passed for the initial save race and the adjacent page check, three per test in each layout.
- After `b029f29`, a fresh production build passed all four targeted Chrome reruns across both layouts. The expanded DOCX test places a citation between two separately quoted TeX instructions alongside a real verbatim environment and checks the downloaded XML.
- Three additional in-memory probes passed 672 cases of quoted source reassignment and review, 700 combinations of verbatim punctuation and quoted DOCX selections, and 960 collision cases covering grouped, bare and placeholder markers, appended documents, locators, review choices and both output styles. They checked source identity and actual DOCX XML.
- A 5,000-paragraph DOCX test matched all 1,000 real references and preserved all 2,000 literal markers in the exported XML. A follow-up probe covered 140 combinations of separately quoted instructions and actual verbatim environments, including line breaks, matching, transfer and renaming.
- Tests used synthetic library records, disposable browser profiles and isolated clipboard APIs. The sample library resets its edited metadata after a browser reload. The checks verify the saved identity and renewed warning across that reset. The OS clipboard case was excluded. No Rust code changed. These checks did not launch Tauri, native file dialogs, Microsoft Word or LibreOffice. Live fields, tracked revision history, advanced layout and TeX macro expansion remain outside the supported exchange.

## Third Word review repairs

| Finding | Repair and verification path |
| --- | --- |
| 1 | **Done.** `writing_ranges.ts` keeps the original paper IDs and locator options when a paragraph revision moves or splits an InCite label. A changed label requires review. If its extent is unclear, select the marker and displayed text in the review dialog and confirm the selection. `word_review.ts` rejects a selection that would consume a neighboring citation or pasted evidence. Keeping the passage literal leaves the text intact. |
| 2 | **Done.** `word_import.ts` and `word_citation_plan.ts` separate matching from conversion. Matching a standalone `{key}` or `{@key}` saves its current source before **Reformat Document**. A reassigned key requires an explicit choice. An ambiguous match cannot acquire an owner silently. |
| 3 | **Done.** `writing_ranges.ts`, `writing_citations.ts`, `word_citation_plan.ts` and `research_bus_core.ts` identify quotations before splitting lines or renaming keys. Project Writing, Writer and Quick Word keep examples out of the cited list. `writing_bindings.ts` and `word_transfer.ts` retain existing IDs through temporary quotation and later editing. |
| 4 | **Done.** `main_clip_stack.ts`, `writing_citations.ts`, `office_writer_core.ts`, `office_docx.ts` and the Word plan, transfer, review and formatting modules process the complete locator. Try a bulleted page-two clip directly, through the picker or via Project Writing and Writer. Changing the citation to page eight replaces one citation. The excerpt keeps its original page and file. The native export receives a detached copy with the complete display label and verified marker. |
| 5 | **Done.** `word_sources.ts` and `office_word_pane.ts` store the exact occurrence selected by a chart bar or **Go to**. A changed paragraph prompts for a fresh jump. Editing a second occurrence leaves the first intact. |
| 6 | **Done.** `word_citation_plan.ts` separates generated fields from author prose. `word_review.ts` verifies the formatted span before committing. A prefix such as `see “Results”` retains its source and bibliography. The browser and `engine_word_citations.rs` reject nested citation markers and multiline labels. |
| 7 | **Done.** `word_xml.ts`, `word_browser.ts` and `folio-office/src/docx_import.rs` traverse visible Word content controls, inserted blocks, rows and cells in document order. The tests preserve “The primary endpoint FAILED.” between adjacent paragraphs through import and re-export. |
| 8 | **Done.** `writing_citations.ts` protects balanced TeX arguments, including optional groups, comments, whitespace across soft breaks and inline verbatim examples. `word_transfer.ts` retains this protection when Writer turns separate lines into Word blocks. A separate standalone placeholder can still be converted. |

## Third review checks

- Local commits are `df69f45`, `870ee5a`, `9b0d2a8`, `8b419b6`, `ee3f093`, `b5478a4`, `fb7b292`, `c2081f3`, `2589d0d`, `5ed76da` and `54a6ae6`. No dependencies changed.
- Node 22.24.0 passed all 1,318 frontend tests serially. The production build passed TypeScript and Vite. The final shell-core file measures 488,045 bytes. Vite reported the existing mixed static and dynamic import of `main_library_actions.ts`. The license check passed all 55 shipped npm packages.
- An additional in-memory probe exercised 672 combinations of paragraph prefixes, endings and locator revisions after key reassignment. All required review. Restoring the saved source preserved every adjacent character.
- Offline locked Rust suites passed all 135 `folio-app` and 10 `folio-office` tests, including DOCX readback of a bullet with a literal marker beside a reviewed page number and a quoted prefix. Formatting and all-target Clippy with warnings denied passed for both crates.
- Chrome passed all 74 eligible cases in `word_citation_plan.spec.ts`, `word_integrity.spec.ts` and `word_roundtrip.spec.ts` against the production frontend at `2589d0d`. Mateo and Arthur ran serially on loopback port 45708. Tests inspected saved sources, inspector reassignments, undo and redo, blocked exports, review choices and downloaded XML.
- A separate probe found that `\verb|{key}|` could still be converted. After the fix in `54a6ae6`, a fresh production build passed all eight targeted Chrome reruns across both layouts, including the expanded TeX example, DOCX matching, direct multiline quotation and Project Writing → Writer → Quick Word transfer.
- Limits remain for live Word fields, tracked revision history, complex layouts and TeX macro expansion. This lane used synthetic library records and disposable profiles, blocked external requests and isolated InCite clipboard access. The real OS clipboard test was excluded. No Tauri session, native file picker, Microsoft Word or LibreOffice was used for these checks.

## Second Word review repairs

| Findings | Status and implementation |
| --- | --- |
| 1 | Repaired in `office_word_state.ts`, `office_word_pane.ts`, the dock, split and portal hosts. Live edits update other mounted views of the same file. Document replacements also invalidate superseded controls and pending imports. Save checks include the exact file and model under the writing lock. Pop-outs keep their own recoverable edits on conflicts. |
| 2 | Repaired in `qiqqa_annotation_report.ts`, `main_workspace.ts` and `saveWordCopy`. The viewer builds a filtered report snapshot. Browser download and native file export share a separate save path. An empty selection stays empty. |
| 3 and Writing 8.7 | Repaired in `writing_ranges.ts`, `word_citation_plan.ts` and `word_review.ts`. Original IDs follow the surviving tokens across quoting, whitespace changes and regrouping. A verified rename affects only the specific edited tokens. Reformat Document ignores TeX arguments while accepting standalone placeholders. |
| 4 and Writing 8.4 | Repaired in `writing_ranges.ts` and `office_word_pane.ts`. A continuous run of typing or deletion uses one history entry with its original metadata and selection. Unknown native restorations keep their text literal. Select-all replacement clears a fully replaced capture even when the new prose shares a suffix. |
| 5 and 8 | Repaired in `word_xml.ts`, `word_browser.ts`, `word_package.ts`, `office_docx.ts`, `word_transfer.ts` and `crates/folio-office`. Visible runs supply text and control characters. Paragraph settings, deleted runs and hidden runs are excluded. Both encoders define nine heading styles with outline levels 0–8. Writer retains deeper heading markers for Word exchange. |
| 6 | Repaired in the citation plan, Word editor, sources and review dialog. Damaged labels remain attached to the original papers and cannot silently become a second citation. The review dialog edits individual locators, prefixes, suffixes and author options. It checks the draft and source identity again before applying. |
| 7 | Repaired in `writing_versions.ts`, `writing_recovery.ts` and the main and portal recovery actions. Numeric changes are listed and saved. Style-only recovery relabels the latest paragraphs so newer text and titles survive. |

Undo is scoped to a mounted text field and bounded to 80 operations with a text budget of two million UTF-16 units, retaining at least two operations. A sibling refresh or switching panes starts a new field history. Writer’s seven- through nine-hash headings are for Word exchange. Standard Markdown supports six heading levels. Live field codes, tracked revision history and advanced DOCX layout remain outside this lane.

## Second review checks

- Local changes are in `465a615`, `0843e47`, `4279f77` and `de413b7`. This branch also includes `f32eab3`, a cherry-pick of the shared clipboard layer adjustment `5f270a6`.
- Node 22.24.0 ran all 1,267 frontend tests serially with zero failures, skips or cancellations. The final build passed TypeScript and Vite. The production shell-core file is 476,210 bytes. Vite reported the existing mixed static and dynamic import of `main_library_actions.ts`. The license check passed all 55 shipped npm packages.
- Offline locked Rust checks passed all nine `folio-office` tests, four `folio-app engine_word_citations` tests, formatting and all-target Clippy with warnings denied for `folio-office`. The new codec tests inspect actual XML styles, numeric ranges and two successive encodings of visible text.
- Chrome ran `word_citation_plan.spec.ts` and `word_roundtrip.spec.ts` serially against the production build on loopback port 45761. All 50 eligible cases passed across Mateo and Arthur at `4279f77`. The suite checks reloads, stale detached controls, recovery proposals, filtered report downloads, review dialogs, citation identity, Undo and Redo, visible run text, deep heading styles and downloaded DOCX XML. After the final bulk-edit safeguard in `de413b7`, both layouts passed all 14 targeted citation ownership and history reruns.
- Tests used private profiles, blocked external requests and disabled the InCite clipboard API. The existing OS copy/cut/paste case was deliberately excluded in both profiles. The checks did not launch Tauri, native file dialogs, Microsoft Word or LibreOffice. No release artifacts were produced.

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
