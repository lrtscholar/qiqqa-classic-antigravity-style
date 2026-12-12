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
