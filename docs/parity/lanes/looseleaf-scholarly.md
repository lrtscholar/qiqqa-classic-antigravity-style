# Looseleaf Scholarly Web Browser

From Home, open Tools and choose Scholarly Web Browser. This lane covers the existing search and reference workflow on `codex/research-scholarly`. It adds no Zotero matrix rows.

| Area | Status | Behavior |
| --- | --- | --- |
| Search and browser destinations | Implemented | A blank search starts without sending a request. Enter in Search query runs Crossref, whichever provider is selected. Enter in Web address opens that address through `openExternal`. A custom address shows the actual host and can be reset to the provider address. |
| Provider preferences | Implemented | The ruled index supports arrow keys, Home and End. Preferences stays available if every provider is hidden. A Reader command can show a hidden provider for that lookup. The optional EZproxy prefix applies only to generated browser addresses. These settings last for the session. |
| Result identity | Implemented | Editing a query clears previous records. Only the latest matching request can supply results, including after a shell redraw. Buttons import the displayed record. Add by identifier opens the existing lookup dialog for review before adding. Empty and failed responses have separate messages. |
| Appearance | Implemented | Looseleaf uses the current desk, pad pattern, paper, clip, tape, ink and marker settings. In narrow panes the index moves above the search sheet. Classic retains its theme colors. |

## Files and verification

Paths below are relative to `apps/desktop`. The view is in `src/qiqqa_web_browser.ts` and `src/boot.ts` loads `src/styles/looseleaf_scholarly.css`. The view's 27 inline style attributes were removed from the code and from `tests/unit/inline_style_baseline.json`.

On Windows with Node 22.24.0, 13 checks passed across `tests/unit/looseleaf_scholarly.test.ts`, `inline_style.test.ts`, `open_external.test.ts` and `scholarly_fetch_route.test.ts`. The new tests use local markup and simulated responses, launches, printing and imports. A focused HTML scan found no raw interpolations or assignments, and the stylesheet parsed successfully.

No live providers, institutional proxy or library writes were exercised. Integration owns the build, browser and native checks, including keyboard focus, enlarged text, narrow panes, dark palettes and print layout. No new dependencies or persistent settings.

## Follow-up to the first independent review

All three findings at `e53d601b` were addressed in this lane.

| Finding | Change | Regression check |
| --- | --- | --- |
| Adjacent windows appeared in Print | Print results is available only for displayed Crossref records. A temporary section outside the dock contains the query summary and source metadata. Print media hides its siblings, removes fixed page heights and lets the results flow across pages. Completion, preview failure and a webview returning without an event all clean up the section. | In a split layout, print a long result set beside a Reader. The status bar, tabs, browser address and Reader should be absent. Close preview and confirm that the panes return. |
| Repeating a Dictionary lookup kept an unrelated URL | `src/main_tab_reader.ts` starts a new provider address for every explicit lookup. Ordinary tab changes still retain custom addresses. | Look up a selection in Dictionary, edit the URL, switch tabs and verify the edit survives. Repeat the lookup for the same text and verify Wiktionary returns. |
| Result cards implied a final citation key | Results and printouts omit the provisional key. The import payload is unchanged. | Review an undated record before importing. It should show no guessed key or date. |

All 18 serial checks passed across `looseleaf_scholarly`, `inline_style`, `open_external`, `scholarly_fetch_route` and `vite_layers` on Node 22.24.0. The changed source files and `e2e/looseleaf_scholarly.spec.ts` passed targeted TypeScript checks. PostCSS parsed the stylesheet. The new offline browser cases cover the repeated Reader command and print media beside a Reader. Integration still needs to run them. Print media emulation checks layout and cleanup. A native print preview remains a separate check.
