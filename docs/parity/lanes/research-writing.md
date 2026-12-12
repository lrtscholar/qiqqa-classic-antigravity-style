# Project writing

Branch `codex/research-writing` starts from `release/v2.0` at `a65c043`. The feature runs locally. Research Studio owns project storage, conflict recovery, the Writer and Notes destinations, and navigation to the reader. Paths below are relative to `apps/desktop/`.

| Capability | Implementation | Status | Independent review |
| --- | --- | --- | --- |
| Draft and focus | `src/research_writing.ts` and `src/styles/research_writing.css` provide Markdown editing, a preview, a collapsible companion, a word goal from 1 to 1,000,000, and a retry action for failed saves. Each edit calls the project save handler immediately. Analysis waits for a 150 ms pause. | Built | Pending |
| Reverse outline | `src/research_writing_core.ts` retains source offsets, headings, opening sentences, word totals, and distinct resolved sources. Select a paragraph or key to navigate to its exact text. A paragraph of at least 35 words without a recognized citation or key problem gets a question about support. | Built | Pending |
| References and repair | Search project papers and evidence sources, filter uncited records and step through mentions. Check case-insensitive key uniqueness across the full active library. Explicitly replace one unresolved key with a known project key while keeping other occurrences and page locators intact. Writer asks for confirmation when unresolved keys remain. | Built | Pending |
| Evidence and planning | Insert labeled observations or source excerpts with an available page and citation. Review a plan grouped by saved claim, including stances, personal interpretations and revision questions. Appending the plan preserves the draft. Missing sources retain a saved title and page where available, with a check reminder. | Built | Pending |
| Handoff | Copy or download the current Markdown. Send it to Writer or create a note. Notes receive a local link for each uniquely resolved citation and page or chapter. Preview buttons use the same local record identity. | Built | Pending |

## Scope and interpretation

- The outline presents the first sentence as a reading aid. The writer decides the purpose of each paragraph and whether its sources support it. The method draws on the [University of Wisconsin–Madison Writing Center](https://writing.wisc.edu/handbook/processandstructure/reverseoutlines/) and [Purdue OWL](https://owl.purdue.edu/owl/general_writing/the_writing_process/reverse_outlining.html).
- Word counts use the shared Submission Desk counter. Outline entries include list items and block quotes. Fenced code is excluded from outline and citation diagnostics.
- Writer accepts letters A–Z, digits, underscores, colons and hyphens in a key. Unsupported, missing or ambiguous keys cannot be inserted as project citations. The evidence kinds `Highlight`, `Abstract` and `Direct quote` denote source excerpts. Other kinds retain their labels. The app cannot verify a quotation against an original document.
- The preview handles headings, lists, quotations, emphasis, code and citations. HTML and external media remain inert. The editable text, Markdown download and Writer handoff preserve the user's Markdown. The note handoff adds local page and chapter links.
- No dependencies, new persistence keys or external requests are needed.

## Initial builder checks

- Node 22.24.0 passed `tsc --noEmit` and the 13 tests in `tests/unit/research_writing.test.ts`. Coverage includes offsets, duplicate keys, unsupported suffixes, source handling, injected markup, note links, selection safety and single-occurrence repair.
- The complete unit suite passed 621 of 622 tests. The existing `tests/unit/deep_ocr_core.test.ts:113` expects an unreachable Ollama service. This machine had a reachable server without the requested OCR model. The service and its configuration were left unchanged.
- `npm run check:licenses` passed for 55 shipped packages. An isolated Vite production build of the component and CSS succeeded.
- An isolated Playwright harness in Chrome used the repository's accessibility audit with light and large-text dark high-contrast palettes at widths from 320 to 1,280 pixels. It checked editing, undo, scroll position in an 84-paragraph draft, target validation, filtering, citation repair and cancellation, plan insertion, retry after a failed save, Writer warnings, note page links and Markdown download. Both runs reported zero audit issues.
- Full shell integration, the ten-persona suite and independent judging remain with the integration branch.

## First review fixes

The [first independent review](judge-research-writing-r1.md) found two blockers. The fixes below use the integrated `fa76908` baseline. Follow-up review is pending. The integration owner handles library-scoped renames and recovery across window unloads (findings 1 and 5).

| Finding | Change | Verification |
| --- | --- | --- |
| 2, citation identity | `src/writing_citations.ts` supplies token positions and clusters to Research Writing, Writer and Word export. It excludes escaped mentions, email addresses, code, math and link targets. `src/office_writer_core.ts` reuses each resolved document's reference number. | Mixed case, commas, repeated sources, old aliases, unsupported key suffixes, protected text, actual Word XML and browser preview |
| 3, imported markup | Writer assembles escaped text and citation fragments once. Tracked changes annotate manuscript prose and cannot rewrite generated tags or imported citation metadata. | Markup-like names, title fallbacks, punctuation and literal mentions across all seven built-in styles |
| 4, exact append | `src/office_clip_target.ts` preserves each input and adds only the missing line breaks. | LF and CRLF boundary cases, persisted state reload and an app-level append into Writer |
| 6, undo | `src/research_writing.ts` retains the most recent insertion, citation repair or plan in memory for each library/project pair. The Undo button and keyboard fallback survive navigation during the session. They restore only if the draft still matches that edit. | Native insertion disabled in Chrome, project switches, navigation, later typing, toolbar and keyboard undo |
| 7, sample material | Cards and accessible button names distinguish sample papers during citation selection and repair. | Chrome accessibility checks and assertions for both visible and accessible names |

EPUB locations are displayed as chapters in evidence, new citations, plans, preview and Notes. Existing EPUB page-style locators keep their position and remain unchanged in the source draft. Both reflowable and fixed-layout books use the reader's existing `?page=` route.

- Node 22 passed the TypeScript check, the production Vite build, and 82 focused unit tests, including `tests/unit/research_writing_handoff.test.ts`.
- `e2e/research_writing.spec.ts` and `e2e/office_review.spec.ts` passed all 30 cases on `mateo-novice`, `samira-night-stylus` and `arthur-low-vision` in the production browser build. The complete ten-persona run belongs to CI.
- The serial unit run passed 951 of 952 checks in this lane. The remaining Vite layer check requires registration of `writing_citations` in the integration branch's shared `vite.config.ts`. Two journal performance checks exceeded their timing budgets during concurrent browser tests and passed on the serial rerun.

## Round 2 repairs

The second review found three blockers and three major issues on `2f4a6fe`. The writing branch handles findings 1, 2, 4, 5 and 6. The integration branch handles concurrent project saves in finding 3. A fresh review is still needed.

| Finding | Changes | Regression checks |
| --- | --- | --- |
| 1. Library ownership | `office_state.ts` and `office_word_state.ts` store Office and Quick Word documents under separate keys for every library, including the default. `main_workspace.ts` checks the current library and offers an explicit copy or separate start for unassigned files. The originals stay intact. Submission Desk takes its snapshot from the same Office loader. Publish drafts, compiled output and bibliographies are separate in memory. | Two libraries with identical keys, real Word XML, switching libraries and back in Chrome, read-only previews, stale versions, default and native UUID backup and restore. |
| 2. Citation edits | `research_bus.ts` edits only identified stores. `research_bus_core.ts` follows real citation tokens in this library’s manuscripts, slides, linked draft notes and manually edited cells. Literature metadata needs the matching document. Evidence snapshots, older unassigned notes, copied abstracts, code, quotations and recovery files stay intact. `main_shortcuts.ts` follows the same rules for Quick Word and Publish. | Actual Note and Writer handoffs, a duplicate ID in another library, a renamed key with different capitalization, clipboard excerpts, escaped mentions, email addresses, examples, links and LaTeX citations. |
| 4. Currency | `research_writing_core.ts` escapes captured dollar signs. `writing_citations.ts` and prose diagnostics distinguish typed prices from math. | Two prices and two source citations on one line, generated and typed. Both citations reach Notes, preview and the exported Word document. |
| 5. References | `office_writer_core.ts` and `office_docx.ts` number the abstract before the body, reusing a number for repeated sources. Writer preview now renders the abstract. LaTeX and Typst also collect its references. | IEEE preview and unzipped Word XML, an unclosed abstract fence, repeated keys and mixed case. |
| 6. Missing EPUB | `research_writing.ts` and `research_writing_core.ts` use the saved chapter locator if the original book has gone. | Evidence card, insert control, excerpt and plan retain “ch. 7”. |

The main regression files are `tests/unit/research_writing_scope.test.ts`, `tests/unit/research_writing_handoff.test.ts` and `e2e/research_writing.spec.ts`. The clipboard browser test now normalizes Windows CRLF to LF before checking the exact text, bullets and line breaks.

### Round 2 verification

- Node 22.24.0 passed all 992 desktop unit tests with zero skips, including 113 targeted checks. TypeScript, Vite production build and the license check passed. The shell core is 440.19 kB and all 55 shipped npm packages passed the permissive license gate.
- The production build passed all 63 browser cases together across `mateo-novice`, `samira-night-stylus` and `arthur-low-vision` after the Windows line-ending correction. The set covers Writing, Office and review, Clipboard Stack, Submission Desk, Research Sync and vault restore.
- A follow-up found that native UUID libraries use the same underlying Synthesis Matrix key. Each hand-edited cell now records its own library ID. A rename skips other libraries, imported material and older unassigned cells. Six additional Matrix checks passed across the same three browser personas, for 69 distinct passing cases. A separate unit test uses two native UUIDs sharing one matrix.
- No native Tauri window or live institutional library was used. The full ten-persona run and the new independent review remain integration checks.

## Round 3 repairs

This pass started at the integration snapshot `faa28ea`. The independent review found four ways to lose or misdirect saved work and one rendering error. The earlier scores for A through F were 8.6, 9.0, 9.5, 7.5, 9.2 and 9.2. The changes below address the Writing side of those findings.

| Finding | Behavior and implementation | Regression coverage |
| --- | --- | --- |
| 1. Matrix ownership and competing edits | `matrix_store.ts` and `studio_vault_core.ts` give each native or named library its own Matrix. Only previously identified cells are carried over automatically. “Previous entries” offers unassigned entries for matching papers and leaves the older record intact. Each save compares the changed cells against fresh data. “Review unsaved edits” offers both versions, copy, discard or another checked save. | Two simulated desktop libraries in separate tabs, two edits to different cells, stale same-cell edits and intervening changes during review. Tests cover migrated custom columns, verified cells, prior Reader menu IDs, automatic extraction, envelopes with the wrong owner and backup inventory. |
| 2. Source links | `reader_clip_events.ts` and the Research Studio note generators include library and document IDs. `research_bus_core.ts` recovers the owner from older owned notes. `main.ts` checks the active library and the catalog before opening a location. The Reader and literature notes use a chapter locator for books. | A shared paper ID in the wrong library, older and current links, escaped title characters, reserved URL characters and an EPUB callout. |
| 3. Notes handoffs | `research_bus.ts` uses the Focus lane’s `editKnowledgeRecord` so renames and transfers share one lock. The Focus lane owns insertions, acknowledgements and their simultaneous-transfer test. | Requires integration with `knowledge_store_lock.ts` and the Focus lane’s Knowledge changes. This branch was tested with that shared lock module. |
| 4. Writer confirmation and Office saves | `writing_store_lock.ts` serializes changes by storage key. `office_state.ts` and `office_clip_target.ts` check the confirmed version and live library inside the write. Changed destinations require renewed confirmation. Quick Word and citation edits use the same locking approach. | Real two-tab appends with and without Web Locks, a separate Writer edit, cancellation while blocked, library switch, a Quick Word race and a rename racing stale Writer and Matrix snapshots. |
| 5. Prices in Notes | `knowledge_markdown.ts` handles escaped punctuation, links, code and math in source order. Real inline math still renders. Callout headings preserve their source links and use the safe markup helper. | Two prices on one line keep both page anchors. An ordinary price, code, actual math and literature-note links have separate checks. The HTML ratchet was reduced by three raw interpolations. |

The regression suites are `tests/unit/research_writing_concurrency.test.ts`, `e2e/writing_integrity.spec.ts` and `e2e/research_writing.spec.ts`. Matrix recovery drafts remain in the affected window until saved, copied or discarded. A browser close warning protects pending writes. No native window or institutional data was used.

### Round 3 verification

- TypeScript, the production build and all 55 shipped npm package license checks passed. Vite reported 442.19 kB for the shell core.
- All 120 production-browser cases passed across `mateo-novice`, `samira-night-stylus` and `arthur-low-vision`. These covered Writing, Office and review, Clipboard Stack, Copilot, vault restore and Research Sync. The Reader and literature-note follow-up was then checked separately.
- The final build passed 18 follow-up browser cases on those three profiles. Each profile selected text in the Reader, sent it to Methodology, created a literature note and followed the source link back to the highlighted paper. The other checks exercised scope, recovery and the rendered price example.
- The final Node 22.24.0 desktop unit run passed all 1,034 tests with zero skips. A fresh independent review, the ten-persona CI run and native checks remain with integration.

## Round 4 repairs

This pass starts at integration `f0f2859`. The independent review recorded A–F scores of 8.7, 9.0, 9.5, 7.8, 9.2 and 9.3. The following changes address three blockers and two major findings. A fresh reviewer will score the integrated result.

| Finding | Changes | Regression coverage |
| --- | --- | --- |
| Rejecting an insertion removed a different occurrence of the same word | `writing_changes.ts` carries exact Markdown ranges through typed edits, citation renames and accept or reject. A change crossing an edit boundary stays unresolved. The manuscript, preview and Word export use the same position checks. | The inspector rename and reject flow runs in `writing_review.spec.ts`. Unit tests inspect the resulting Word XML, cover repeated phrases and emoji, and exercise shorter keys, deleted text and uncertain ranges. |
| Concurrent literature notes lost papers after reporting success | `knowledge_actions.ts` creates or updates a literature note inside the shared Knowledge lock. The picker, empty state, Reader and Research Sync wait for a successful save before reporting it. | Two browser tabs select different papers, including through the IndexedDB fallback. A blocked write leaves no ghost note and the picker can retry. A library switch cancels a queued insert. |
| Outgoing links could open another library’s article | `note_sources.ts` resolves the note owner and prefers its exact primary document. A key or alias must be unique. The preview, block references, transclusions, inspector, graph, search and local read API use the same source checks. Source names and passages containing link examples are literal. | The browser test opens a note with a foreign owner and a matching local key and ID. Unit tests cover collisions, missing papers, escaped examples, code, graph edges, embedded blocks, aliases and local API backlinks. |
| Stale Writer and Quick Word edits disappeared | `writing_recovery.ts` keeps an unsaved copy per file and library in tab session storage. Retry checks the prior file. Review compares changed fields, preserves other tools and checks the saved file again under its lock. The author can download text or the full file and explicitly discard. The window remains protected while anything is unsaved. | Two browser tabs test the initial conflict, a third change while reviewing, a fresh review, retry, navigation, reload, download, canceled discard and confirmed discard. `writing_versions.ts` tests keep unrelated Office tools, newer paragraphs and sample labels intact. |
| Appending Reader text disabled renames for the rest of a Matrix cell | `matrix_authorship.ts` tracks the boundaries of typed text as Reader passages accumulate. Renames skip captures. Highlight deletion respects matching authored prose. | Unit tests exercise multiple appends and edits, a second rename, missing or malformed ownership and identical passage text. `writing_integrity.spec.ts` combines a real Reader selection with a typed Methodology citation and a later inspector rename. |

### Round 4 verification

- Node 22.24.0 passed TypeScript, the production build and all 55 shipped npm license checks. Vite reported 459.88 kB for the shell core with no circular chunk warning.
- The full desktop unit run passed 1,073 of 1,074 tests with zero skips, including all 23 cases in `research_writing_round4.test.ts` and `research_writing_concurrency.test.ts`. The unrelated `journal_pool_perf.test.ts` timing check recorded a p95 idle slice of 12.8 ms and 13.1 ms on an isolated repeat. Integration is tracking journal timing separately. No threshold changed here.
- The targeted production checks used disposable browser contexts. The native close handler was typechecked only. Browser recovery uses per-tab session storage where available. If that storage refuses the copy, the warning explicitly directs the author to download before leaving the window. A fresh review, native checks and the ten-persona suite remain with integration.

## Round 5 repairs

The independent review of `bbf4be1` verified all five round 4 reproductions. It found five more blockers and two major issues. The pre-repair scores for A–F were 8.4, 9.0, 9.5, 7.4, 8.9 and 9.2. These repairs need a fresh independent score on the integrated branch.

| Finding | Change and regression coverage |
| --- | --- |
| Reading stage and literature picker overwrote personal conclusions | `literature_source.ts` records the exact generated source and updates it only if unchanged. Author revisions to headings, suffixes, aliases, titles, tags, folders and status survive. Edited source sections and older notes with uncertain boundaries stay intact. Notes shows the incoming material in Review source update for manual comparison. The tests exercise the stage selector, picker, repeated headings and an edited source. |
| The scaffold replaced the manuscript with invented results | All seven templates in `office_writer_core.ts` now provide section headings alone. `office_writer.ts` appends with a separate tracked insertion and preserves the saved comparison. A later sentence stays separate when the writer rejects the insertion. |
| InCite mistook measurements for citations | `word_citations.ts` acts only on explicit, uniquely resolved placeholders or previously generated references whose exact text, position and source still match. `writing_ranges.ts` carries or invalidates positions as the author edits. Tests cover both sample sizes from the review, displaced and edited references, code, inline math, quotations and ordinary adjacent citations. |
| Renaming a paper changed a quotation | `clip_stack_core.ts` records the actual generated tags for each format. The remainder is literal source material. The caret, Writer and Quick Word transfers retain it through editing, key changes, preview, bibliography and export. Tests cover all nine formats, matching keys inside and outside the source, repeated renames, emoji, LaTeX and Word XML. |
| A collection could open another library’s article | `main_clip_stack.ts` and `knowledge_clip_targets.ts` preserve each paper’s library and document ID. `note_sources.ts` checks identities for previews, outgoing links and local search. Unassigned, missing and ambiguous sources stay unresolved. A captured example link cannot become a real paper link. The browser check changes the owner on reload while keeping both IDs and keys identical. |
| Headings disappeared on the way to Quick Word | `word_transfer.ts` emits independent blocks in order, preserving depth, consecutive headings and a final empty section. Tests also cover fenced code and quotes. |
| Quick Word fields lacked accessible names | `office_word_pane.ts` identifies each field by block type and position, with row and column on table cells. Chrome verifies the labels on every text field and their uniqueness. |

The Discourse ledger also sends typed blocks to Quick Word. Nested quotations, complete highlighted passages, measurements and examples are literal. New claims and evidence retain their library owner. Only a unique, matching source outside the captured text can change key. Older and foreign evidence remains readable as text. The Word transfer leaves the secondary Typst manuscript alone if the outline has unverified sources. InCite bibliography entries keep their original text.

### Round 5 verification

- Node 22.24.0 passed TypeScript, the production build and all 55 shipped package license checks. Vite reported 467.70 kB for the shell core without circular chunks. Vite also warned that the shell services bundle reached 504.16 kB.
- The targeted Writing, Office, citation, Notes, Clipboard Stack and guardrail unit tests passed, including `tests/unit/research_writing_origins.test.ts`. The first group ran 267 tests. The additional Research Studio, desktop call and inline style checks ran 20. There were no skips.
- `e2e/writing_provenance.spec.ts` passed 21 production Chrome checks with one worker across `mateo-novice`, `samira-night-stylus` and `arthur-low-vision`. Tests used disposable profiles and the app’s Reader event contract. Native checks, full CI and the next independent review remain with integration.

## Round 6 repairs

The independent review verified all seven round 5 reproductions. The pre-repair A–F scores were 8.4, 8.9, 9.6, 7.6, 9.1 and 9.2. The changes below address findings 1–4, 7 and 8 on `e167916`. The integration branch owns the separate native formatting and reference numbering findings 5 and 6. Scoring the integrated result requires another independent review.

| Finding | Change and regression coverage |
| --- | --- |
| 1. A copied attribution opened a different article after key reuse | `literature_source.ts`, `knowledge_clip_targets.ts` and `note_sources.ts` bind generated wiki targets to the original encoded library and document IDs. The key stays visible as an alias. New and existing literature notes retain the source through a header refresh. Search excludes literal examples. Tests reassign the old key, remove the original, switch libraries and check the preview and outgoing links. |
| 2. Project drafts lost source boundaries | `research_writing.ts`, `research_project.ts` and `research_renames.ts` keep editable Markdown and the source positions together in a single revision. Preview, diagnostics, Brief, navigation, browser undo, draft recovery, Notes and Writer consume those positions. The picker checks library ownership. Chrome covers editing a passage, undoing its removal, reloading, sending both copies and renaming the example key. |
| 3. Rejecting a deletion made source text editable as a citation | `office_writer_track.ts` saves relative source ranges with each removal and restores only those spans at the verified position. Repeated Backspace and Delete combine correctly. The tests cover both ends of a selection, ordinary prose adjacent to the passage and repeated text. |
| 4. Source symbols became Markdown | `writing_citations.ts` masks literal characters before block classification and separates the copied spans before inline parsing. The actual characters stay in the source. Unit tests inspect the unzipped DOCX text, check preview, FODT, LaTeX, Typst and Quick Word, and distinguish genuine formatting from leading measurement signs, asterisks, code fences, dollar signs and example keys. |
| 7. The clipboard picker lost abstract and body edits | `office_writer.ts`, `clip_stack_picker.ts` and `writing_versions.ts` save the abstract on input, keep the body mounted while picking and preserve the capture metadata with the correct text during recovery. Chrome switches modes and transfers both fields to Quick Word before an inspector rename. |
| 8. Reject could not locate a final paragraph | `writing_changes.ts` anchors live deletions to adjacent text across line breaks. The browser checks remove the paragraph with and without its preceding separator. An uncertain location still leaves the change pending. |

### Round 6 verification

- TypeScript and all 316 targeted unit tests passed on Node 22.24.0 without skips. All 55 shipped packages passed the license check. The 14 new unit cases are in `tests/unit/research_writing_boundaries.test.ts`.
- The production build reported 483.63 kB for the shell core and 496.98 kB for shell services with no circular chunks. Both pure modules `writing_changes` and `note_sources` moved to the shell core.
- The 54 production Chrome cases in `e2e/writing_provenance.spec.ts` and `e2e/research_writing.spec.ts` used one worker across Mateo, Samira and Arthur. The first run caught a regression when a select-all edit included unchanged section headings. The editor now isolates the changed characters inside the selected range. All 54 passed on the rerun.
- After the final search and Notes adjustments, nine targeted Chrome cases on the same three profiles passed. The tests used disposable local data and the Reader event fixture. The complete ten-persona suite, native shells and the independent score are pending integration.

## Round 7 repairs

This pass starts at `254d908`. The [round 7 review](judge-research-writing-r7.md) scored A–F at 8.2, 8.8, 9.6, 7.2, 9.0 and 9.2 before these repairs. The status below describes the implementation. Scoring the integrated work remains with the independent reviewer.

| Finding | Status | Behavior and regression coverage |
| --- | --- | --- |
| 1. Rapid key reuse cited the new owner | Done | `research_renames.ts` verifies whole chains and swaps by document ID against consecutive catalog snapshots. `research_bus.ts` applies each batch once per destination. `writing_bindings.ts` and `word_transfer.ts` preserve identities and reject mismatched owners before formatting. Tests cover successive inspector edits, repeated events, an older draft, an explicit correction with an unchanged label, undo and the actual bibliography in Word XML. |
| 2. A second window changed the source during confirmation | Done | `research_studio.ts`, `local_revision_lock.ts` and the Writer and Notes destinations verify the saved project, source records, library and destination while committing the copy. A stale dialog leaves the manuscript untouched and asks the author to confirm the updated draft. The Chrome test changes both keys in another tab. |
| 3. Rejecting a deletion changed the cited paper | Done | `office_writer_track.ts` keeps relative paper IDs alongside deleted literal spans. Verified renames follow those IDs. An unverified restoration stays pending for review. Tests include partial tokens, reassigned keys, a literal example, a restored paragraph and an older change without an identity. |
| 4. An edited note header opened a different paper | Done | `knowledge_actions.ts`, `knowledge_clip_targets.ts` and `note_sources.ts` bind generated wiki targets to a library and paper. The visible key remains editable. Tests prepend a personal summary, then check the source update proposal, preview, outgoing links and missing originals. |
| 5. A page link followed the promoted PDF | Done | `research_writing.ts` and `research_writing_core.ts` carry a locator’s file identity through preview, undo, Notes and Writer. Preview checks the selected source before opening a page. The browser test creates two local PDFs, sends a Reader selection through Evidence and promotes the other file. |
| 6. Binder moves erased references | Done | `office_writer_binder.ts` moves exact sibling sections with their source ranges, pending changes, comments and citation IDs. The tests inspect headings in Quick Word, Word XML, duplicate headings, CRLF and a reverse move. |
| 7. New prose inherited a deleted source | Done | `writing_ranges.ts` uses the actual selection and retains only surviving text fragments. Tests cover a shared initial letter or period, replacement by new cited prose, preview, Notes and undo. |
| 8. Import reinterpreted measurements | Done | `office_docx.ts` keeps imported runs literal. In Writer, **Match selected Word citations** links only complete, unambiguous selections. Tests reimport and re-export a measured value with a literal key and exercise a different XML prefix, deleted runs and a soft break. |
| 9. Word comments attached to the first repeated phrase | Done | `writing_changes.ts` records and rebases the selected range. `office_docx.ts` maps it to actual rendered runs. Unplaceable comments remain visible in Writer with a warning and are omitted from Word. Tests inspect the XML around the second occurrence, styled text, a heading and a formatted citation. |

### Round 7 verification

- The new Node cases are in `tests/unit/research_writing_identity.test.ts`. The first parallel desktop run recorded a 12.6 ms idle slice at p95 in `journal_pool_perf.test.ts`. A serial run passed all 1,208 cases at p95 3.3 ms with no change to the limit. A follow-up found that deleting and restoring a capture could reorder optional fields, which prevented sending a fresh draft. The handoff now compares every saved field by value and still refuses changed sources.
- The Chrome checks used a local production build, disposable profiles, a single worker, two synthetic PDFs and the Reader event fixture. The first broad follow-up passed 55 of 56 Mateo cases. InCite had treated a pinned author marker as a generated label. The marker check in `word_citation_plan.ts` matches the Word lane at `c2a3892`, so only verified generated labels are reformatted.
- After the handoff and marker fixes, Node 22.24.0 passed all 1,209 tests with one worker, including 17 new unit cases and no skips. TypeScript, the production build and the license check passed for all 55 shipped npm packages. Vite reported 481.71 kB for the shell core and 426.98 kB for shell services. The existing mixed static and dynamic import warning for `main_library_actions.ts` remains.
- All 11 low-vision cases passed. On the rebuilt app, the eight checks for InCite, consecutive renames, stale confirmation and re-adding a clip passed across both `mateo-novice` and `arthur-low-vision`. Together the runs covered 70 distinct passing cases. The browser regressions are in `e2e/writing_provenance.spec.ts` and `e2e/browser_primary.spec.ts`.
- This lane exercised browser workflows. The native PDF hash comes from the Papers lane. Writer imports visible Word paragraphs and basic structure. It does not reconstruct a document’s complete style sheet, revision history or comment threads. Historic unverified source identities cannot be recovered from their spelling alone. The complete persona matrix, native runtime and independent review remain with integration.

## Round 8 repairs

[Round 8 review](judge-research-writing-r8.md) scored A–F at 8.4, 8.9, 9.6, 7.3, 9.0 and 9.1 before these repairs. Commit `feab5c6` covers this lane’s changes from `6097aab`. Findings 4 and 7 concern Quick Word replacement and InCite command arguments. The Word lane owns both. Another independent review is needed after integration.

| Finding | Status | Changes and regression coverage |
| --- | --- | --- |
| 1. Leading blank line shifted saved evidence | Done | `office_writer.ts` and `knowledge_obsidian_wiring.ts` assign the saved or pending text after mounting each textarea. The test sends a leading newline and measured quotation from Studio into Notes and Writer, edits the abstract and body, renames a cited key and inspects unzipped DOCX XML. |
| 2. Clipboard replacement had no Undo | Done | `writing_history.ts`, `main_clip_stack.ts`, `research_writing.ts`, Writer and Notes keep the actual selection, deleted text, attribution and paper IDs together. Picker and toolbar edits have their own undo step. Browser tests cover keyboard undo and redo, the Studio button, identical text, tracked revisions, untracked Writer, Notes formatting and a reload after saving. Replacing an entire raw YAML note with a clip from a different paper preserves its new source even when both clips have the same ending. |
| 3. Long edits lost attribution on undo | Done | Reverse text edits and metadata follow the same history cursor. Backward steps go onto a separate redo stack. Grouped edits, single keystrokes and branching are covered in `tests/unit/research_writing_history.test.ts`. An unverified native restoration protects the text as literal and asks the author to review the citations. |
| 5. Renaming a key changed quoted examples | Done | `writing_citations.ts` checks a full line for paired quotation marks while excluding delimiters inside code, links, math and captured text. Studio, Notes, Writer, renames and exports preserve examples. Tests include single and double quotation marks, apostrophes, emphasis, guillemets and East Asian quotation marks, with an active citation outside the quotation. |
| 6. Quota recovery turned examples into citations | Done | `research_recovery.ts` uses the editor’s portable Markdown exporter. A deliberate project quota failure produces identical downloads. A second tab reopens a literal measurement and example without a blockquote or citation. |
| 8. The binder moved the wrong section | Done | `office_writer_binder.ts` refreshes headings and offsets on edit, updates counts in place and rejects stale controls. Chrome prepends a heading, immediately moves Results up and checks that a subsequent jump selects Methods. |
| 9. A bulleted citation lost its page and PDF | Done | `writing_citations.ts`, `writing_bindings.ts`, `research_writing.ts` and `research_writing_core.ts` recognize the Stack’s in-bracket page and page range. Notes gets a link to the first page. Two local PDFs verify that undo retains the original ID and that promoting the other file produces a visible unavailable warning instead of opening the wrong PDF. |
| 10. Regression test raced a tracked deletion | Done | `e2e/writing_provenance.spec.ts` waits for the first revision and its removed binding before reading the paper ID. |

### Round 8 verification

- The original 2,500-paragraph paste timed out before reaching the save handler in production Chrome. A large, cancellable paste now makes a single textarea edit. A 167,500-character draft saved 2,500 citations, then kept the final captured passage through a ten-character replacement and undo.
- Node 22.24.0 passed TypeScript and the production build. All 55 shipped npm licenses passed. Vite reported 497.07 kB for shell core and 440.02 kB for shell services. The existing mixed static and dynamic import warning for `main_library_actions.ts` remains.
- The first full serial run missed an unrelated first-keystroke timing limit in `journal_pool_perf.test.ts`. All five journal checks passed in isolation. Two full serial reruns passed 1,264 tests each with zero skips, including nine new unit tests. The last run measured 5.51 ms for the first keystroke and a 3.2 ms p95 idle slice. No threshold changed.
- Production Chrome used one worker, disposable contexts, synthetic PDFs, local-only routes and an in-memory picker clipboard. The broad Mateo run passed 47 cases. The follow-up passed 14 of 15 on its first run. A new assertion expected the deletion first, but Writer lists the insertion first. The corrected check verifies both revisions and passed on rerun. All ten low-vision cases passed. A further raw YAML probe reproduced the matching-suffix error and passed after the fix. The final build passed all six targeted checks across both profiles, bringing the combined coverage to 50 distinct Mateo and 11 low-vision cases. The new browser tests are in `e2e/writing_provenance.spec.ts` and `e2e/browser_primary.spec.ts`.
- Undo history belongs to each mounted editor. Studio retains the latest eligible insertion, plan or repair for the project during the session. History keeps up to 8,192 steps or eight million changed characters, always retaining the latest edit. Native runtime and the full persona matrix remain untested here.

## Integrated Writing review follow-up

The combined review of `27f2509` found two attribution problems. Both reproduced with local fixtures before repair.

| Path | Repair | Verification |
| --- | --- | --- |
| Evidence → Writing → Writer → Quick Word → InCite | `research_writing_core.ts` records the exact literal ranges as it assembles each evidence insertion and argument plan. `research_writing.ts` uses the same ranges for previews and insertion, including inserted spacing. Only the generated attribution is live. `writing_ranges.ts` and `writing_citations.ts` preserve literal braces in portable Markdown and handle repeated at signs without hiding the real source. | `tests/unit/research_writing_handoff.test.ts` exercises clips, box excerpts, reading notes, comments, direct quotes, claims, questions, interpretations, missing sources, nested examples and an author’s deliberate placeholder. It checks saved IDs, preview, DOCX text, source lists and repeated InCite formatting. |
| Recovered project → Brief and Project guide | `research_brief.ts` and `research_guide.ts` give `research_brief_core.ts` the library identity used by Writing. A matching key and paper ID from a different library now require review. | `tests/unit/research_brief.test.ts` loads an accepted project with a foreign binding and checks that the unrelated local paper cannot enter a draft-only reference list. Guide and historical file checks use explicit library identities. |

TypeScript and 245 serial Node 22 tests passed locally with zero skips. A separate sweep of 462 input variations covered direct insertions and plans, each with ranges and as portable Markdown. All 1,848 cases retained just the intended source. The browser regression in `e2e/research_writing.spec.ts` exercises the complete handoff with the same literal key and authored placeholder. Browser, production build and integrated checks belong to the integration runner. Existing drafts without recorded ranges cannot be distinguished safely from authored citations by inspecting the text alone and were left untouched.

## Portable quotation boundaries

The integrated reviewer found 42 ways for a quoted fragment in one source to pair with a closing mark elsewhere after Markdown export and reimport. The paired quote hid the attribution between them. The same 42 cases failed here on `6c74369`.

- `writing_ranges.ts` writes standard Markdown numeric references for quotation marks in source material that could pair across fragments. Direct quotes keep their outer marks when safe. Contractions stay readable.
- `writing_citations.ts` renders escaped punctuation and quotation references once, including inside links. `word_transfer.ts` restores that punctuation as literal text in the editable Quick Word abstract and body, shifting the original paper bindings and captured spans with it. Code, TeX arguments and already captured text remain intact.
- `tests/unit/research_writing_handoff.test.ts` checks seven quotation pairs, two evidence types and three insertion paths. It also checks authored quotations, typed closing marks, links, code, numeric examples, later paper identities, repeated formatting and the actual Word XML.

TypeScript and all 290 focused Node 22 tests passed with zero skips. The separate 1,848 syntax checks and 462 quotation-boundary checks passed. An older downloaded Markdown file that has already lost source boundaries remains ambiguous. No migration attempts to infer an author's intent from that file.
