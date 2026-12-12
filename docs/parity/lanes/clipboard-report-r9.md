# Native annotations before the first Reader visit

PR #56, round nine, findings 2 and 3. This follow-up starts from `b4f929d` and covers desktop annotation exports and their test fixture.

## Changes

Both the JSON action and the report viewer read saved annotations for the selected papers before preparing their content. Opening a paper in Reader is no longer a prerequisite. The report skips detail reads for papers whose independent notes cannot pass the chosen visibility and tag filters. Markdown and Word share the rendered report.

`main_doc_detail.ts` reads one paper at a time through the existing desktop command. `bridge.ts` and `native_annotation_notes.ts` check the document, library, annotation and anchor information, then apply the existing mirror and privacy rules. `main_actions.ts`, `main_workspace.ts` and `qiqqa_annotation_report.ts` stop the export on missing, refused or mismatched reads. The report offers a retry. A library change or closed report invalidates the read.

## Verification

Node 22 passed 34 serial tests across native notes, Reader annotations, desktop calls, HTML safety, inline styles, silent catches and Vite layers. Targeted TypeScript diagnostics passed for all six changed application modules. The novice profile passed all nine cases in `apps/desktop/e2e/annotation_exports.spec.ts` on a localhost Vite development server with Chrome. The fixture simulates listener registration and cleanup, document reads, native save dialogs and writes. Checks cover startup, mixed opened and unopened papers, changed notes, suppressed notes, omitted unselected papers, refused and missing details, a different library, retry and erasure across reload.

Only disposable profiles, synthetic data and simulated IPC were used. No production build, native executable, full suite, live library, external service or system clipboard was used. The existing native detail command also loads Reader metadata, so large selections incur a per-paper cost. The historical mirror limits in [round eight](clipboard-report-r8.md) still apply.
