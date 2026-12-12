# Looseleaf Home and Library review, round 4

**Hold.** Both round 3 findings are fixed. One additional wrong-paper path remains in the optional Library layout. Reviewed `de9674d23ad844808ea29a1ee01dc444c6fba93f`, including `a6aa949` and `25908fc`. All paths below are relative to `apps/desktop/`.

| Category | Score / 10 | Evidence |
| --- | ---: | --- |
| A Correctness | 9.3 | Related now moves the current row and the item pane together. A linter result can still open the wrong paper in Sniffer. |
| B Parity | 9.5 | Home, Classic and optional Library share the paper system. Related now explains a filtered destination and keeps the original view. |
| C Guardrails and security | 9.8 | Scoped themes, existing escaped rendering, shared scholarly transport and library-aware note ownership. No new dependency. |
| D Data safety and sync | 9.2 | Rejected batch edits leave records untouched. Sniffer validates each request against its session, but a linter action can start the session on a different paper. |
| E UX and accessibility | 9.4 | Keyboard focus returns to the catalog after Related. An explicit linter action may unexpectedly require a Library selection. |
| F Code quality and tests | 9.4 | Focused regressions exercise both round 3 fixes. The Sniffer coverage misses explicit targets from the bibliography linter. |

## Findings

1. **Major — Sniff Crossref on a linter finding opens the selected Library paper instead.** Select A in the optional layout. Open Folio tools → Lint the bibliography and citekeys, then choose Sniff Crossref on a missing DOI for B. The modal lists the entire library and forwards the exact finding's document at `src/bib_linter.ts:307–311` and `src/main_shell_actions.ts:501–512`. The active tab remains Library. At `src/main_actions.ts:491–503`, the tree's current row takes precedence over B. I reproduced A's ID and query for B's button with one selected row. With zero or two selected rows the same button refuses to open B. Classic without a tree opened B in my probe. Import writes the session's document at `src/qiqqa_sniffer.ts:508–525`. This creates a wrong-target risk, although no write takes place until a user imports or edits.

   Distinguish implicit shortcuts and palette actions from explicit targets. Resolve the former from the current selection, require the latter to belong to the originating active library, and honor the requested paper even when outside Sniffer's pool. Test B's identifier and query with A, both or neither selected, including a pre-existing Sniffer filter. Keep the existing stale-response protections.

## Verification and limits

- `src/library_batch_ui.ts:99–112` submits instructions before any mutation. `src/qiqqa_library_parity.ts:81–105,110–142` checks the original connected catalog, selection and target objects before applying changes. I exercised the production dialog and listeners with a memory-only DOM substitute. All 16 combinations passed across Classic and optional layout, Apply and Delete, live selection, changed selection, detached catalog and changed layout. The rejected edits changed neither tags nor titles.
- `src/zotero_layout_ui.ts:630–640` routes Related through `src/qiqqa_library.ts:408–418,839–859`. That path updates the chosen IDs, current row and details before revealing a row, including an off-window target. I read the new browser assertions at `e2e/zotero_layout.spec.ts:77–165`.
- 113 tests passed under Node 22.24.0 across ten focused suites covering Home, Library, layout, Crossref candidates, knowledge writes and clipboard notes. The linter probe used the real modal handlers and the two pinned shell functions with in-memory UI and state doubles. I did not perform a Crossref request, mutate a real record, run a browser or build, or use native dialogs. Production browser checks remain with integration.
