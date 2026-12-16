# Looseleaf Library and Reader review, round 7

**Pass at `73971f4eb2f367750d2690b8bfaf9dd65917732b`.** Zero blockers, majors or minors. Scope covers the two round 6 findings and the shared command paths in the Library lane. File references start at `apps/desktop`.

| Category | Score / 10 | Evidence |
| --- | ---: | --- |
| A Correctness | 9.7 | All eleven command scenarios returned the intended record, ordered group or empty result. |
| B Parity | 9.7 | Classic checks and the optional three-pane selection remain distinct. Quick Copy follows the focused pane. |
| C Guardrails and security | 9.8 | No new dependencies, persistence keys or I/O. Existing clipboard and lookup boundaries remain in use. |
| D Data safety and sync | 9.7 | Empty or ambiguous selections cannot silently supply a single paper. Layout refreshes preserve the last deliberate selection. |
| E UX and accessibility | 9.6 | Keyboard focus in either pane and pointer interaction now agree. Closing Configuration requires no corrective click. |
| F Code quality and tests | 9.6 | One shared handler covers both input paths. New browser regressions complement the resolver tests. Both changed source files remain below 1,000 lines. |

## Rechecks

1. **Resolved, tool closure.** `src/qiqqa_dock_layout.ts:146–149` now finds the active tab after normalization. `src/main_workspace.ts:275–278` updates the kind on every dock render and only selects a document on interaction. With ASReview selected before filtering to Tufte, Shift+F1 then Ctrl+W left both lookup and Quick Copy on Tufte. An empty view yielded no record. `e2e/zotero_layout.spec.ts:416–423` exercises the X without refocusing Library.
2. **Resolved, split keyboard focus.** `src/qiqqa_dock_layout.ts:607–616` handles bubbling focus and pointer presses using the same pane callback. Reader to Library and Library to Reader returned different, correct papers. Closing the last Reader pane restored the Library target. `e2e/zotero_layout.spec.ts:446–463` exercises the split lookup. The one-paper and ordered-group rules in `src/main_paper_selection.ts:28–75` remain intact.

## Verification

- Node 22.24.0 passed 51 of 51 tests in `sniffer_targets`, `zotero_layout`, `qiqqa_library_filters`, `library_parity_core`, `identifier_core`, `vite_layers`, `metadata_lookup_order` and `looseleaf`. The targeted diff whitespace check passed.
- My in-memory harness used the shipped samples, catalog filter, shell, workspace, dock and focus handlers, global shortcut dispatch, palette actions, resolver and Quick Copy. At each of 11 states I checked lookup, split references and bibliography output. All 33 command outcomes matched. Swapping only the dock and workspace modules back to `865b786` reproduced incorrect output in seven states, including both round 6 cases.
- Pane DOM, clipboard, formatter and downstream dialog I/O were doubles. No real records or clipboard were changed. I did not run a browser, native app or build. Visual and end-to-end checks belong to integration.
