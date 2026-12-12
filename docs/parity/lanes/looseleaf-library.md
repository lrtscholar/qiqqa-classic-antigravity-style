# Looseleaf on Home and in the Library

## Scope and status

| Surface | Status | What changed |
| --- | --- | --- |
| Home | Implemented | A taped library sheet, aligned reading recommendations, removable and resizable task and activity cards, a quotation on a sticky note and responsive study shortcuts. The Shelf scene and the user's card choices stay intact. |
| Classic Library | Implemented | Ruled collections, highlighted filters, metadata slips, a separate selection mark and the existing document colour stripe. Card and table views report the current paper when the user clicks, right-clicks or uses the arrow keys. |
| Both library tables | Implemented | Restored native table layout. The old shared flex row put each record's fields inside the title column. Regression checks compare header and cell edges in both views. The compact row leaves 24 pixels for the checkbox. |
| Optional three-pane view | Implemented | Collections and tags share a notepad. The catalog and item pane use separate sheets. Child controls live inside the spanning table cell, and the item pane retains its links, tags and collapsible sections. |
| Other themes | Preserved | The paper stylesheet is restricted to Looseleaf. Correct column alignment, current-item accessibility, authored line icons and shorter Home labels apply across themes. User tags, saved names, document colours and custom theme choices still come from the library or user settings. |

## Files

- `apps/desktop/src/styles/looseleaf_library.css` uses the shared paper, line pattern, font, rule and shadow tokens. The shell imports this stylesheet after the foundation.
- `apps/desktop/src/styles/library_v2.css`, `apps/desktop/src/styles/zotero_layout.css`, `apps/desktop/src/library_table_view.ts`, `library_tree_ui.ts`, `qiqqa_library.ts`, `qiqqa_library_layout.ts`, `zotero_layout_core.ts` and `zotero_layout_ui.ts` contain catalog presentation and accessibility changes.
- `apps/desktop/src/icons.ts`, `qiqqa_start.ts` and `qiqqa_start_hub_cards.ts` provide toolbar and shortcut icons, labels and pressed states.
- `apps/desktop/e2e/library_table_checks.ts`, `library_v2.spec.ts`, `library_model.spec.ts` and `zotero_layout.spec.ts` check header geometry and current-record changes.

## Independent review follow-up

- The judge reproduced a mismatch between the highlighted paper and the parent of a newly saved note. `qiqqa_library.ts`, `main_tab_library.ts`, `qiqqa_library_toolbar.ts` and `zotero_layout_ui.ts` resolve the current visible paper when an action runs. Empty results, Trash and multiple selection cannot supply a single parent. The treegrid drops checks for records outside its results. Expansion, the details pane, attachment eligibility and the toolbar follow a single click.
- `knowledge_productivity_suites.ts` checks the parent again inside the vault write lock. `main_actions.ts` checks a pending attachment again after the native file picker returns. A changed target cancels the operation. `qiqqa_sniffer.ts` temporarily includes an explicitly opened Library record outside an existing Sniffer filter, identifies the exception, and keeps the filter setting.
- `zotero_layout_core.ts` distinguishes year and attachment ties. The rendered rows, arrow keys, Quick Look and Shift ranges share the resulting order. `library_interactions.ts` restores horizontal position and focused controls in the same dock pane after a sort or virtual row replacement. The collection header can wrap before its New button at larger text sizes.
- `e2e/zotero_layout.spec.ts` checks the actual saved document ID and citekey, a deliberately delayed vault write, a prior Sniffer filter, empty results, expansion keys and tied publication years. `e2e/library_v2.spec.ts` checks the far-right Pages sort and scrolling a 1,200-record catalog. `tests/unit/zotero_layout.test.ts` covers secondary ordering by attachment and year.

## Second review follow-up

- In `8455e9d`, the optional treegrid tracks a current row, a fixed range anchor and the ordered selected paper IDs. Plain clicks and ordinary keyboard navigation replace the selection. Ctrl or Cmd toggles membership, Shift extends or shrinks a range, and empty selection stays empty. The count, highlight, item pane, keyboard commands, tags, drag payload, context menu, bibliography and Quick Copy read that selection. Classic checkboxes remain independent.
- `zotero_layout_core.ts` applies the shared Notes library ownership policy. Legacy unscoped notes retain their existing visibility, and unowned clipboard excerpts stay hidden. Child notes record the library, paper and key. The Notes pane and expanded item rows also check ownership before opening a note.
- `qiqqa_sniffer.ts` associates each Crossref request with its exact query, session, paper and library. Moving through the pool or changing the query invalidates prior results. Stale responses and detached Import buttons cannot write to another paper. The Classic vertical filter rail now accommodates enlarged labels without changing the bottom dock.
- This round touches `qiqqa_library.ts`, `qiqqa_library_filters.ts`, `qiqqa_library_parity.ts`, `zotero_layout_ui.ts`, `zotero_layout_core.ts`, `main_actions.ts`, `main_tab_library.ts`, `main_workspace.ts`, `main_cite.ts`, `qiqqa_sniffer.ts` and `styles/looseleaf_library.css`.

## Verification

- 82 tests passed in a serial Node 22 run across `home_honest`, `home_v2`, `library_model`, `library_fix_round1`, `library_parity_core`, `zotero_layout`, `html_safety`, `inline_style` and `vite_layers`.
- The initial 1280 × 800 Chrome run on `b6aeebf` reproduced misaligned columns using the two existing BibTeX test records. The accessibility audit had no finding for the broken geometry, which now has its own regression checks.
- After the current-record follow-up, reran 53 relevant Node tests across both HTML and inline-style guards and the four library and layout suites. All 53 passed.
- After the independent review, 83 tests passed under Node 22 across `zotero_layout`, `library_parity_core`, `library_model`, `qiqqa_library_filters`, `html_safety`, `inline_style`, `vite_layers`, `knowledge_write` and `library_fix_round1`. Targeted TypeScript diagnostics were clean for all 12 changed TypeScript files, using a locally cached copy of the Node declarations for tests.
- The second review fixes passed 90 targeted Node 22 tests, repeating those suites and adding `crossref_candidate`. TypeScript reported zero diagnostics on the 12 changed source and test files. The new Playwright checks in `zotero_layout.spec.ts` exercise a real drag payload, confirmation dialog without deleting anything, numbered tags, multi-selection and empty scope, note ownership across libraries, and a delayed mock Crossref response. These browser checks are for the coordinated integration run.
- Child notes use the draft source type. Generated Literature Notes are the dedicated target for synced highlights and Clipboard Stack. The follow-up regression in `tests/unit/clipboard_knowledge.test.ts` builds two child notes with the Library’s actual factory, saves both through the vault writer, adds a clip, refreshes highlights and adds another clip. Both drafts remain unchanged and all three passages reach one separate Literature Note. All 23 tests passed across `clipboard_knowledge` and `zotero_layout` for this follow-up.
- Batch edit, merge and move-to-trash dialogs keep the selection they opened with. A replaced pane or changed tree selection cancels the operation. The range regression changes the layout while confirmation is open and verifies the original records remain in the test library. This follow-up passed 43 narrow Node checks across `library_model`, `library_parity_core`, `library_fix_round1` and `zotero_layout`, plus targeted TypeScript diagnostics on the changed source and test.

## Third review follow-up

- `a6aa949` sends Related links through the same selection, focus and scroll path as the item list. An item outside the current view leaves the filters and selection intact and explains how to find the paper. Changed files include `zotero_layout_ui.ts` and `qiqqa_library.ts`.
- `library_batch_ui.ts` submits edit instructions only. In `qiqqa_library_parity.ts`, the originating catalog, selected records and active paper must still match before any batch mutation, merge or move to Trash. In `qiqqa_library_layout.ts`, the Classic Edit checked button has its own ID so opening and dismissing the dialog preserves the button.
- Node 22.24.0 passed all 90 tests in the ten second-round suites above. A complete source typecheck and a separate strict check of `e2e/zotero_layout.spec.ts` with cached Node declarations passed. The two additional Playwright tests exercise both directions of a Related link, hidden targets, a changed selection during Batch Edit, switching layouts while edits are pending, and the Classic trigger after cancellation. Browser execution is with the integrated build.

## Fourth review follow-up

- In `f57db5e`, the bibliography linter, Reader, Brainstorm, InCite and Expedition identify the exact paper and source library when opening Sniffer. The shell checks that the record is still live. A changed catalog also invalidates bulk fixes in the linter. Library controls additionally require the same visible single target. Palette and keyboard commands resolve the current view at invocation, including filtered Classic results and search-only records. The Sniffer session retains an explicit target outside its own filters, clears earlier results and cannot reopen records from a previous library.
- The Classic keyboard test checks the original selected ID, stage, both tags and an unaffected second paper. It no longer depends on a notification that a follow-up synchronization can replace. `a415dd2` adds a three-pane regression for a missing DOI on a specific book with an unrelated, multiple or empty selection and an active PDF-only pool.
- `sniffer_targets.test.ts` exercises the shell and linter callback under Node, including a reused ID in another library, a replaced or deleted paper, a Reader text selection and a search-only paper. All 98 Node 22 tests passed in the ten second-round suites plus `research_power_tools` and `sniffer_targets`. Browser execution, full typecheck and production build for this follow-up are with integration.

## Fifth review follow-up

- `8191ede` centralizes the paper used by Sniffer, metadata lookup, Quick Copy, the selected-item connector and Reader commands in `main_paper_selection.ts`. Classic checks belong to the active library and override the current row for bulk commands. Both layouts respect Trash, an empty selection and full-text results. A connector response uses its captured library snapshot. A focused Reader takes precedence over background panes.
- `4e4f73b` exercises palette lookup through both layouts. `dec8693` checks actual IDs reaching the Quick Copy formatter and connector response, including scoped Classic checks, an empty tree, full-text-only results and a Reader. It also checks palette targets and cancels metadata writes to replaced records.
- `4f2090e` checks Ctrl+L responses and field merges against the original selection, library, live record and current query. The Reader test exercises the active dock and cancels a delayed OCR click after navigation.
- All 144 targeted Node 22 tests passed in the twelve fourth-round suites plus `cayw_rendered`, `fulltext_search`, `metadata_lookup_order`, `metadata_resolve_core`, `library_import_formats`, `library_pro` and `auto_export_library`. The tests use in-memory callbacks for clipboard, connector, Reader and metadata I/O. This lane left the build, typecheck and Playwright execution to integration.

## Integration and limits

- Implementation commits `a0657dd` and `1401265` build on the shared Looseleaf foundation and shell at `5c0158a`. The integration branch owns the import in `boot.ts`.
- The local Chrome run covered the previous production build only. Final visual verification, the new Playwright checks, a typecheck, packaging and a separate review belong to the integration pass. The lane did not run them or exercise a user's desktop library.
- The new rules affect Home and the classic and three-pane library controls. The focus session, shared toolbar, reader, and research and office views are handled separately. A table with many visible columns scrolls inside its pane to keep its column labels readable.
- The independent-review follow-up has targeted source and Node coverage. Browser checks on the rebuilt app, an actual native file picker and a fresh independent score remain integration checks. No private records or desktop clipboard were used.
