# Looseleaf Expedition independent review, round 2

**Hold for one major issue. Zero blockers.** I reviewed `c28200b..cb1e303`, including `1b56e3a`. The design and behavior score covers the Expedition ledger and the shared paper design. Every category must reach 9.5.

| Category | Score | Evidence |
| --- | ---: | --- |
| A · Correctness | 9.4 | Reader links and AutoTag exclusions now match the core results. Opening Expedition still has different effects depending on where the user starts. |
| B · Design and behavior | 9.4 | The ruled index, clipped pad, article, metadata and Reader links share the same paper and ink choices. The discrepancy between navigation routes still affects behavior. |
| C · Guardrails and security | 9.8 | No new dependencies or remote calls. Typed HTML escapes the tested labels and rule text. The command uses the reported desktop path. |
| D · Data safety and sync | 9.2 | Request ownership protects against stale results. Three ordinary navigation handlers can still change persistent library tags. |
| E · UX and accessibility | 9.5 | Named fields, focus return, expansion state, visible counts, full topic labels and narrow layouts are present. The native side effect is absent from the opening labels. |
| F · Code quality and tests | 9.6 | Focused coverage exercises the real renderer, payload builder, record mapping and concurrent requests. The tests should also distinguish navigation from tag updates. |

## Finding

1. **Major. Opening Expedition from Home or Library can write tags to up to 1,000 papers.** The Home tooltip offers browsing at `apps/desktop/src/qiqqa_start.ts:195`. The paper swatch promises to open the paper at `src/qiqqa_library_layout.ts:343–346` under the same desktop directory. Yet `src/main_tab_start.ts:107–109` and `src/main_tab_library.ts:147–150,224–227` call the refresh command without its second argument. The default at `src/main_actions.ts:619,636–638` enables tag writes. The Tauri handler at `apps/desktop/src-tauri/src/cmd_ml.rs:119–134` forwards the flag to `crates/folio-app/src/engine_desktop_library.rs:703–731`, which calls `add_document_tag`. These call sites predate this lane. Reader and the command palette already open the tool without writing. Remove the implicit refresh in the three navigation handlers or pass an explicit `false` for a read-only preview. Keep paper selection intact. Test that navigating from each entry point never sends a write and that Refresh still does.

## Retest and limits

- The two round 1 findings are resolved. Eleven tests passed under Node 22.24.0 across `qiqqa_expedition.test.ts` and `qiqqa_library_filters.test.ts`.
- A separate probe compared 512 Reader cases against independent ID-based membership and related-paper calculations. Reorders, missing and ambiguous IDs, labels, link counts and six-link limits matched. The real AutoTag modal callback and payload normalized mixed-case duplicates, gave ignored terms precedence and escaped text resembling markup.
- I ran the four pinned Home, Library and Reader handlers in memory with the real refresh function and a recording desktop bridge. Home and both Library handlers each submitted `persistTags: true` before opening. Reader opened the selected paper with no write. No actual library changed.
- I inspected the supplied wide and narrow captures from before the toolbar caption changes and reviewed the updated CSS and controls in source. Browser, native, typecheck and build verification remain with integration.
