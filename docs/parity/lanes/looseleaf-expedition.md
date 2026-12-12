# Looseleaf Expedition

Product commit `1a1fb4f` on `codex/research-expedition`. This is a Folio design and evidence-quality pass. It adds no Zotero matrix rows.

| Area | Status | Implementation |
| --- | --- | --- |
| Theme index and paper | Implemented | `apps/desktop/src/qiqqa_expedition.ts`, `styles/looseleaf_expedition.css`, `boot.ts`. A ruled pad, article sheet and metadata slip share the existing Looseleaf tokens. The panels stack in narrower panes. Classic uses its existing palette. The AutoTag editor uses the shared accessible modal. |
| Honest comparisons | Implemented | `qiqqa_expedition_core.ts` and `qiqqa_expedition.ts`. Each bar shows the available members of a theme divided by all unique available theme members. The index shows the analyzed count separately. Links report exactly which themes a paper shares. Removed the old illustrative weights, rank percentages and inert tag checkboxes. |
| Paper identity | Implemented | `qiqqa_discovery_modules.ts`, `main_tab_library.ts`, `main_tab_reader.ts`, `main_tab_incite_expedition.ts`. Use the run’s document order to match IDs to the current catalog. Skip missing and ambiguous matches. Brainstorm receives the mapped members and continues to put the first six on the canvas. |
| Scope and refresh | Implemented | `main_actions.ts`, `main_native.ts`, `main_study_views.ts`, `discovery.ts`. Reset the result and pending owner on a library change. A manual update supersedes an outstanding read-only Review preview. Both use the same desktop command. Display tag writes and analyzed papers separately. |

## Verification

On Windows with Node 22.24.0, all 29 checks passed in the following `apps/desktop/tests/unit` files.

- `qiqqa_expedition.test.ts` covers reorder, removals, duplicate IDs, bad and repeated indices, shared themes after the first three, superseded previews and switching away and back.
- `qiqqa_library_filters.test.ts`, `html_safety.test.ts`, `inline_style.test.ts`, `desktop_calls.test.ts` and `vite_layers.test.ts` passed. Removed 46 inline styles and two raw baseline entries. The first implementation registered the helpers in the views layer.

The desktop engine still analyzes up to 1,000 papers per run. The browser build reports that computation needs the desktop app. No Rust, persistence format, telemetry, external assets or dependencies changed. Integration owns typecheck, builds, browser and native checks. Independent review remains pending.

## Round 1 fixes

Product commit 1b56e3a addresses both major findings and the wrapped toolbar captions from the integration audit.

- The Reader sidebar and menu now open Expedition without triggering tag writes. The shared-paper list gives the total count, identifies the matching themes and shows up to six links with an explicit route to the complete index. Unassigned papers show an explanation. The Reader consumer and Expedition helpers are in the same reader layer of the build.
- The AutoTag dialog and Review inputs trim terms, deduplicate without regard to case and give ignored terms priority. The actual desktop payload also normalizes earlier mixed-case rules before sending. Preferred labels retain their spelling. The dialog explains the five-tag limit and that ignored terms do not clear existing tags.
- Toolbar captions stay on one line. The Reader sidebar drops seven inline styles and two counted raw interpolations.

The six focused Node files listed above passed 31 of 31 checks on Node 22.24.0. The additional tests exercise the command payload and the markup used by the Reader, including a sixth theme and an unassigned paper. Native tag extraction and browser verification remain with integration.
