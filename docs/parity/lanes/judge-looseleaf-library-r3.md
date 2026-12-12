# Looseleaf Home and Library review, round 3

**Hold.** I reviewed `8fa1fd6958e1e057c2cd97e6422f6ccfd778ab21`. Paths are relative to `apps/desktop/`. The four round 2 findings have code fixes. I found one remaining data safety blocker and one navigation regression.

| Category | Score / 10 | Evidence |
| --- | ---: | --- |
| A Correctness | 9.1 | Selection gestures and delayed lookups agree with their targets. Related ignores the chosen paper and stale batch edits still change live records. |
| B Parity | 9.3 | Home and both Library layouts use the same paper, grain, ruling and elevation. The optional item pane cannot navigate to another visible related item. |
| C Guardrails and security | 9.8 | Scoped local styles, escaped labels, shared scholarly transport and library-aware child note lookup. |
| D Data safety and sync | 8.9 | Stale Delete is rejected cleanly. Rejected batch edits leave unsaved changes in the live library. |
| E UX and accessibility | 9.3 | Status, row highlights and ARIA selection now agree. Related activation has no visible effect, and the cancellation message is misleading. |
| F Code quality and tests | 9.4 | Strong selection, ownership and request tests. The changed-selection regression covers Delete but misses the different mutation order in batch edit and the Related navigation path. |

## Findings

1. **Blocker — A canceled batch edit still changes the papers.** `src/library_batch_ui.ts:39–51,99–114`, `src/qiqqa_library_parity.ts:81–104`, `src/qiqqa_library_filters.ts:238`. Select A and B, press Ctrl+E, enter a tag and switch layouts with the dialog open as in `e2e/zotero_layout.spec.ts:261–266`. Apply. In a Node probe using the production dialog and event handlers with an in-memory modal host, both documents gained the tag even though the message said the selection changed and zero persistence callbacks ran. The dialog runs `applyBatchEdit` on the live documents before the caller validates selection. Title replacement and year use the same mutation path. Validate the captured selection before mapping over the documents, or compute changes on copies and update originals only after validation. Test cancellation against the original objects and a fresh render, plus a successful two-paper edit.

2. **Major — Related leaves the previous paper selected.** `src/zotero_layout_ui.ts:630–634`, `src/main_tab_library.ts:85–89,111–114`, `src/qiqqa_library.ts:209–218`, `src/zotero_layout_core.ts:117–128`. With related papers A and B visible, select A and activate B in Related. The handler changes the shell’s preferred ID to B, then the same-scope render retains A. The production reconciliation function returned current A and selected [A] with preferred B. Route explicit navigation through the tree’s single-row selection and reveal logic. Explain when filters exclude the destination. Test that B becomes the only highlighted row, inspector title and child-note parent, including across a virtualized window.

## Verification and limits

I ran 95 targeted Node 22 tests, all passing. A five-row probe checked 4,475 transitions across 179 reachable selection states. I traced the ordered selection through numbered tags, both drag payloads, Quick Copy and Delete. The modal probe confirmed stale Delete issued no callback and live Delete issued one. Live batch edit issued two mutation callbacks.

A separate Node Sniffer probe with in-memory transport and UI doubles passed Next, reversed responses, query edit, stale import, pool change and session replacement. I traced note ownership through indexing, reopening and validation inside the vault write lock. The draft isolation tests passed. The title button now exposes its full text and vertical tab width scales with the font at `src/qiqqa_dock_layout.ts:172` and `src/styles/looseleaf_library.css:305–315`.

I did not run a browser, measure enlarged labels, build the app, use private data or exercise native sync. Browser verification belongs to integration.
