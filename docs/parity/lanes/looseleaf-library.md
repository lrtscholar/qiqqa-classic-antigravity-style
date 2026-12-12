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

## Verification

- 82 tests passed in a serial Node 22 run across `home_honest`, `home_v2`, `library_model`, `library_fix_round1`, `library_parity_core`, `zotero_layout`, `html_safety`, `inline_style` and `vite_layers`.
- The initial 1280 × 800 Chrome run on `b6aeebf` reproduced misaligned columns using the two existing BibTeX test records. The accessibility audit had no finding for the broken geometry, which now has its own regression checks.
- After the current-record follow-up, reran 53 relevant Node tests across both HTML and inline-style guards and the four library and layout suites. All 53 passed.

## Integration and limits

- Implementation commits `a0657dd` and `1401265` build on the shared Looseleaf foundation and shell at `5c0158a`. The integration branch owns the import in `boot.ts`.
- The local Chrome run covered the previous production build only. Final visual verification, the new Playwright checks, a typecheck, packaging and a separate review belong to the integration pass. The lane did not run them or exercise a user's desktop library.
- The new rules affect Home and the classic and three-pane library controls. The focus session, shared toolbar, reader, and research and office views are handled separately. A table with many visible columns scrolls inside its pane to keep its column labels readable.
