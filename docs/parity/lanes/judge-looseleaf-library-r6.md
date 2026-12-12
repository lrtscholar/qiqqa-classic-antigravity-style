# Looseleaf Library review, round 6

**Hold for two major findings, zero blockers.** Reviewed `865b7867f5284e52a08d530f3dfd37eee564d0d0`, including `8191ede`, `4e4f73b`, `dec8693` and `4f2090e`. The ledger update at `6441308` changes documentation only. Scope covers shared Library commands. Paths below start at `apps/desktop`.

| Category | Score / 10 | Evidence |
| --- | ---: | --- |
| A Correctness | 9.3 | Filtering and empty selection now work directly. Closing a tool or moving keyboard focus can still redirect commands. |
| B Parity | 9.4 | Both layouts scope checks and ordered selections. Quick Copy can still disagree with the visible item. |
| C Guardrails and security | 9.8 | The changes retain existing clipboard, network and markup helpers. No new dependency or storage key. |
| D Data safety and sync | 9.4 | The new identity checks protect replaced records. The wrong live record can still be copied or offered for an edit. |
| E UX and accessibility | 9.3 | The missing-selection message helps. Keyboard users can act on another pane without warning. |
| F Code quality and tests | 9.5 | Focused callback tests cover the resolver well. The dock transitions below need coverage. |

## Findings

1. **Major. Closing Configuration can restore the Library visually while commands still use Configuration's selection.** Start with only Home and Library. Select ASReview in Classic without checks. Filter to “Quantitative Information”. Tufte is the only match. Open Configuration with Shift+F1, close its tab with the X, then use Ctrl+K and “Look up details of the selected record” or Quick Copy without clicking inside Library. Both callbacks returned `doc-vanilla` before the round trip and `doc-asreview` afterwards. Clearing the visible selection also returned ASReview. `src/main_shell_actions.ts:334–345` closes the tab and `src/qiqqa_dock_layout.ts:105–119,146` normalizes the dock. Neither updates `state.tab`, which remains `settings`. `src/main_paper_selection.ts:31–32,52–54` therefore takes the global fallback. Derive the active kind from the normalized focused tab on every dock render, preserving the Library's current row. Test closing a tool with one and zero visible matches.

2. **Major. Keyboard focus crossing a split leaves commands attached to the old pane.** With Library left and Reader open on ASReview right, click in Reader. Use Shift+Tab to reach the Library catalog, move the highlight to Tufte and run Quick Copy or the palette lookup. In a two-pane callback probe, Library `focusin` with the current row and global ID both set to Tufte still yielded ASReview in both commands. A Library pointer press corrected both. `src/qiqqa_dock_layout.ts:603–611` only updates the focused group on `pointerdown`. `src/main_workspace.ts:275–278` therefore misses keyboard focus, and `src/main_paper_selection.ts:20–23,33,53` resolves the Reader. Route bubbling `focusin` through the same focus handler. Cover both directions with keyboard navigation and verify the IDs reaching the commands.

## Verification

- All 29 tests passed under Node 22.24.0 across `sniffer_targets`, `zotero_layout`, `qiqqa_library_filters`, `identifier_core` and `vite_layers`. The direct round 5 scenarios now pass, including Classic checks, Trash, search-only papers, empty and multiple tree selections, and Ctrl+L invalidation.
- Separate in-memory probes used the shipped sample records, production filter, dock, resolver, Quick Copy and palette actions. I substituted event targets, rendering, formatting, clipboard and dialog I/O. No real records were changed.
- Integration log `int132pw.log` records passing Mateo palette, linter and keyboard checks before `4f2090e`. I did not run a browser, build, typecheck, native shell or live connector.
