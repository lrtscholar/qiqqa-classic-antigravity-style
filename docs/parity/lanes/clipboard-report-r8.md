# Reader erasure and annotation exports

PR #56, round eight, finding 3. The base was `26e506d`. This repair covers erasure in the Reader and the resulting JSON, Markdown and Word report data. It leaves the other two round-eight findings to their own lanes.

## Changes

- **Done for new marks.** The Reader already saves structured marks. `main_actions.ts` no longer adds a second copy of their text to margin notes. Inspector deletion, eraser mode and sidebar deletion all remove the structured mark.
- **Done for tracked native copies.** `native_annotation_notes.ts`, `qiqqa_doc_extra.ts`, `bridge.ts`, `main_doc_detail.ts` and `main_native.ts` record the native annotation ID under its library and paper, including if a save finishes after erasure. A concurrent detail read waits for those IDs. An empty detail response clears previous notes. Stale reads and rows from another library or paper cannot supply text for the export.
- **Done for independent notes.** `qiqqa_doc_metadata_panel.ts`, `qiqqa_annotation_report.ts` and `main_workspace.ts` keep full notes beside live marks. Equal text or a shared prefix cannot identify a duplicate. Legacy notes marked private remain visible in the Reader and stay out of the exports. An annotation-only tag match cannot expose unrelated notes.

## Checks

Node 22 passed 32 serial tests across `native_annotation_notes`, `reader_annot_core`, desktop calls, HTML safety, inline styles, silent catches and Vite layers. Targeted TypeScript diagnostics passed for all nine changed application modules. The test files run through Node and Playwright. Standalone TypeScript diagnostics for the tests lack the Node type declarations in this checkout.

The novice Chrome profile passed six checks in `apps/desktop/e2e/annotation_exports.spec.ts` against the localhost Vite development server. These covered the only mark, one of two marks, the last mark, a reload, intentional independent notes, a simulated native save and detail refresh, JSON, Markdown, Word XML, filtering and cancellation. Fixtures used disposable profiles, synthetic text and mock clipboard and desktop APIs. No production build, full suite, live library, physical clipboard or native binary was used.

## Limits

The native database still retains its original row. These exports exclude a known mirror by ID using the saved document extras. An older database row without a recorded ID, or an ID lost before it could be saved, cannot be safely distinguished from an independent annotation using text. Those rows remain available. This change does not erase separate Clipboard Stack captures or notes deliberately created from a passage.
