# Project writing

Branch `codex/research-writing` starts from `release/v2.0` at `a65c043`. The feature runs locally. Research Studio owns project storage, conflict recovery, the Writer and Notes destinations, and navigation to the reader. Paths below are relative to `apps/desktop/`.

| Capability | Implementation | Status | Independent review |
| --- | --- | --- | --- |
| Draft and focus | `src/research_writing.ts` and `src/styles/research_writing.css` provide Markdown editing, a preview, a collapsible companion, a word goal from 1 to 1,000,000, and a retry action for failed saves. Each edit calls the project save handler immediately. Analysis waits for a 150 ms pause. | Built | Pending |
| Reverse outline | `src/research_writing_core.ts` retains source offsets, headings, opening sentences, word totals, and distinct resolved sources. Select a paragraph or key to navigate to its exact text. A paragraph of at least 35 words without a recognized citation or key problem gets a question about support. | Built | Pending |
| References and repair | Search project papers and evidence sources, filter uncited records and step through mentions. Check case-insensitive key uniqueness across the full active library. Explicitly replace one unresolved key with a known project key while keeping other occurrences and page locators intact. Writer asks for confirmation when unresolved keys remain. | Built | Pending |
| Evidence and planning | Insert labeled observations or source excerpts with an available page and citation. Review a plan grouped by saved claim, including stances, personal interpretations and revision questions. Appending the plan preserves the draft. Missing sources retain a saved title and page where available, with a check reminder. | Built | Pending |
| Handoff | Copy or download the current Markdown. Send it to Writer or create a note. Notes receive a local page link for each uniquely resolved `[@key] (p. N)` pair. Preview buttons use the same local record identity. | Built | Pending |

## Scope and interpretation

- The outline presents the first sentence as a reading aid. The writer decides the purpose of each paragraph and whether its sources support it. The method draws on the [University of Wisconsin–Madison Writing Center](https://writing.wisc.edu/handbook/processandstructure/reverseoutlines/) and [Purdue OWL](https://owl.purdue.edu/owl/general_writing/the_writing_process/reverse_outlining.html).
- Word counts use the shared Submission Desk counter. Outline entries include list items and block quotes. Fenced code is excluded from outline and citation diagnostics.
- Writer accepts letters A–Z, digits, underscores, colons and hyphens in a key. Unsupported, missing or ambiguous keys cannot be inserted as project citations. The evidence kinds `Highlight`, `Abstract` and `Direct quote` denote source excerpts. Other kinds retain their labels. The app cannot verify a quotation against an original document.
- The preview handles headings, lists, quotations, emphasis, code and single-key citations. HTML and external media remain inert. The editable text, Markdown download and Writer handoff preserve the user's Markdown. The note handoff adds local page links.
- No dependencies, new persistence keys or external requests are needed.

## Builder checks

- Node 22.24.0 passed `tsc --noEmit` and the 13 tests in `tests/unit/research_writing.test.ts`. Coverage includes offsets, duplicate keys, unsupported suffixes, source handling, injected markup, note links, selection safety and single-occurrence repair.
- The complete unit suite passed 621 of 622 tests. The existing `tests/unit/deep_ocr_core.test.ts:113` expects an unreachable Ollama service. This machine had a reachable server without the requested OCR model. The service and its configuration were left unchanged.
- `npm run check:licenses` passed for 55 shipped packages. An isolated Vite production build of the component and CSS succeeded.
- An isolated Playwright harness in Chrome used the repository's accessibility audit with light and large-text dark high-contrast palettes at widths from 320 to 1,280 pixels. It checked editing, undo, scroll position in an 84-paragraph draft, target validation, filtering, citation repair and cancellation, plan insertion, retry after a failed save, Writer warnings, note page links and Markdown download. Both runs reported zero audit issues.
- Full shell integration, the ten-persona suite and independent judging remain with the integration branch.
