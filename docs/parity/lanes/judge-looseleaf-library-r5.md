# Looseleaf Home and Library review, round 5

**Hold for two major findings, zero blockers.** I reviewed `3ac04021eb9ac5dbfe7b8879cec996384f8f0500`, including the linter and Sniffer fixes through `40c409a` and the Expedition integration. Paths are relative to `apps/desktop`.

| Category | Score / 10 | Evidence |
| --- | ---: | --- |
| A Correctness | 9.3 | The linter opens the requested paper. Two other commands still use a paper hidden by filtering. |
| B Parity | 9.4 | The three-pane view honors empty selection in Quick Copy. The two layouts disagree on which record Quick Copy should use. |
| C Guardrails and security | 9.8 | The changed paths use existing transport, storage and escaped labels. No added dependency or new network trigger. |
| D Data safety and sync | 9.3 | Explicit Sniffer actions reject a replaced record or a different library. A stale ID can still be exported, or offered for metadata changes. |
| E UX and accessibility | 9.4 | The new current-row treatment and outside-filter message are useful. The keyboard command can still disagree with the displayed current row. |
| F Code quality and tests | 9.4 | The new production callback tests are substantive. Reuse one selection resolver to prevent inconsistent fallback behavior across commands. |

## Findings

1. **Major. Quick Copy can silently export a hidden Classic paper.** In Classic with no checked records, select the sample ASReview paper and search for “Quantitative Information”. The only visible paper and inspector are now Tufte. `src/qiqqa_library.ts:211–216,424` tracks this as `classicCurrent`. `src/main_cite.ts:46–63,278–285` still uses the old global ID. My in-memory Quick Copy received `doc-asreview`. With an empty result or Trash it also received ASReview. The same ID resolver feeds the connector’s selected-item path at `src/main_cite.ts:439–445`. While in Library, reject Trash, retain deliberate Classic checks, and otherwise use the current row scoped to the active library. Resolve full-text-only records in Classic as well. Test the actual exported ID, empty selection and a checked-paper override.

2. **Major. The palette’s selected-record lookup can open an unrelated paper in either layout.** The same search, or a search with no matches, followed by “Look up details of the selected record” passed ASReview into the metadata dialog. The optional view had cleared its selection after filtering. `src/main_palette.ts:675–684` calls `getSelectedDoc` at `src/app_state.ts:525–526`, which falls back to the last global ID or first document. The dialog can apply changes to that paper at `src/main_metadata_lookup.ts:87–99`. Share the single-record resolution used by Sniffer at `src/main_actions.ts:500–526` when Library has focus. Reject ambiguous and missing targets, and keep explicit Reader actions scoped to their own paper. The Reader fallbacks at `src/main_palette.ts:416,433,450,478` also read global state.

## Verification

- The round 4 finding is fixed. `src/main_shell_actions.ts:501–518` retains the originating library and record objects. `src/bib_linter.ts:227–232,296–323` protects fixes and passes the requested result. Sniffer checks the record and handles a direct target outside the pool. The regression tests cover one, multiple and zero selected rows, replacements, removed records, cross-library ID reuse and Reader text.
- Passed 127 focused tests under Node 22.24.0 across 13 suites. I separately exercised the real search filtering, row reconciliation, shell, Quick Copy and palette selection code in memory with stubbed clipboard, export formatting and dialog endpoints. Sniffer got Tufte in Classic and refused empty selections. Optional Quick Copy respected the tree.
- The integration log `int130apw.log` shows 14 passing optional-layout browser cases on the previous build and two Classic notification assertion failures. The new Classic test checks the resulting stage and tags. I did not run a browser, build, network request, native library or OS clipboard operation.
