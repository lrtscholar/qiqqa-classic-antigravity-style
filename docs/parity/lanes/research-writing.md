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
