# Research Studio · Papers

The Papers view uses the active library supplied by Research Studio. It adds no network requests,
models, storage keys or background work. The host handles project writes, the evidence editor,
Reader, Focus and the full synthesis matrix. The independent review is pending.

| Workflow | Implementation | Checks |
| --- | --- | --- |
| Find and organize papers | `research_papers.ts` and `research_papers_core.ts` search titles, creators, years, tags, stages, venues, DOIs and citation keys. Stage, favourite and sort controls work across Library, Project and Discover. Add and remove actions update membership only after the host confirms a save. | Search and sorting tests, 10,000-record catalog, failed save and empty library |
| Discover related reading | The current question and selected papers guide the ranking. Each matched question term adds 6 points, each shared whole tag 4, each shared full author name 3 and each remaining shared title or tag term 2. Up to four question terms, three tags, three names and four other terms count per paper. Folio’s import, capture and sync markers stay searchable without affecting relevance. | Question-only discovery, self-matches, duplicated tags, accented text, non-Latin terms and workflow tags |
| Compare two papers | Compare pins the first paper and waits for the reader to pick the second. Related uses only the pinned paper. The two columns show shared terms, terms unique to each title or tag list, recorded author names, whole tags and saved sources. End comparison restores the previous filters. | Anchor exclusion, shared and unique terms, responsive layouts, comparison restored after leaving the view |
| Collect evidence | `research_papers_detail.ts` separates abstracts, highlights, highlight comments, reading notes, box notes and box excerpts. Capture sends the entire source or a selection confined to that passage. New note opens the project editor for the selected paper. Valid page links open the Reader. Sample sources carry an explicit label. | Source kind, document ID and page checks, hostile text escaping, selection capture and page navigation |
| Inspect the matrix | Saved columns line up by column ID. Verified entries, unchecked manual entries and suggestions retain different labels. An unchecked model answer without a matched quote cannot be captured. Abstracts and unpaged notes omit the matrix’s synthetic page 1. | Missing or removed columns, page provenance, unsupported suggestions and checked entries |
| Keep controls usable | `styles/research_papers.css` adapts to the available pane width. The catalog renders 20 rows at once. Source pages show up to six annotations per paper or six matrix columns. Search retains focus and caret while narrowing results. | Keyboard input, narrow windows, long metadata, contrast, clipping and target size |

## Scope and limitations

- Connections are explicit metadata overlaps. The view makes no claim about author identity, citation relationships or agreement between results.
- Search scans catalog metadata. Annotations are loaded for the displayed papers on the Annotations tab. Matrix opens saved cells without generating or verifying answers.
- The last project view is remembered in memory. An explicit jump to a paper clears filters. A project switch starts a fresh view.
- The stage menu shows up to 40 stages. Additional imported stages remain searchable.
- Vite layers belong to Research Studio integration. `research_papers_core` belongs in `shell-services` and `research_papers` and `research_papers_detail` belong in `shell-views`.

## Verification

`apps/desktop/tests/unit/research_papers.test.ts` covers the ranking, filtering, comparison, rendering and source rules.
The isolated Chromium exercise uses a temporary host with the Research Studio callback contract, local test records
and the repository audit in `e2e/fixtures.ts`. It checks the component separately from the final dashboard, theme
and native Reader wiring. Integrated persona checks and independent review belong to the Research Studio branch.

On the lane checkout, TypeScript and the npm license check passed. All 13 Papers unit tests passed.
The first full run hit a journal timing assertion and the existing unreachable-Ollama test found a live server.
The serial rerun passed 611 tests, including the journal timing test. The 11 Deep OCR tests passed separately
with Node's `--no-experimental-fetch` flag to exercise the unreachable-server path without stopping Ollama.
The isolated Chromium exercise passed 21 audit states across 330–1180 px viewports.
