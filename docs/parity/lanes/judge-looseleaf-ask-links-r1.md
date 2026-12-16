# Independent review of Ask and Notes in the Windows development preview

| Category | /10 | Evidence |
| --- | ---: | --- |
| A Correctness | 9.3 | The original Ask refresh and sidebar cases are fixed. An older pending reply can still win during typing, and some note links resolve to the wrong target. |
| B Workflow parity | 9.5 | Late abstracts and indexed Reader locations coexist. Link handles ordinary titles and bracketed citekeys in both directions. |
| C Guardrails and security | 9.8 | Escaped templates, local state and library checks. No dependency, endpoint or telemetry changes. |
| D Data safety and sync | 9.2 | Binding and capture offsets move with the edit. A Link action can still change an authored TeX citation. |
| E UX and accessibility | 9.6 | The title wraps beside a fixed-size named button. Ask has a named region and explicit status messages. |
| F Code quality and tests | 9.6 | The detector and editor share a mask. Tests check stored text, geometry and source-specific excerpts. All eight changed source files are under 1,000 lines. |

**Hold for A and D.** I reviewed the eleven files changed in `388f370..37a591b17e1ea743a6672bfddef59c5296f6fd74`, covering 162 insertions and 44 deletions. All three reported examples are addressed. I found no new blockers. The following three issues predate this round and affect the same actions. The rubric requires at least 9.5 in every category. This is a source-only assessment of the Windows development preview. I did not run tests, a browser or a build. No release decision. Paths start at `apps/desktop/src/`.

## Findings

1. **Major — Link can overwrite the key in an authored TeX citation.** With alias `Alpha` and draft text `See \cite{Alpha}. Alpha matters.`, `knowledge_mentions.ts:20–36,89–97,137–153` masks at-sign forms. The generic escape in `note_sources.ts:114–122` hides only the initial `\c`, leaving the first Alpha inside the citation as the replacement site. `knowledge_obsidian_wiring.ts:282–287` persists the malformed call and announces success. The draft note path recognizes these calls at `research_bus_core.ts:301–311,407–412`. Mask the spans from `writing_markers.ts:5–8` before generic escape handling, keeping offsets and line endings. Test both directions, a citation alone, and a citation followed by the same term in prose.

2. **Minor — A reply during the typing delay can restore an old query.** `qiqqa_library.ts:560–583` delays the state change by 160 ms at `quick_search_ui.ts:82–92`. During that interval, `main_doc_detail.ts:168–185` can still accept an earlier Ask and reopen Library. The render reads the previous query at `qiqqa_library_layout.ts:131–135`, and the deferred callback can reschedule that text. Invalidate the old Ask when input changes, keeping the list filter debounced. Test a delayed reply between a keystroke and the filter update.

3. **Minor — Title syntax can redirect a link.** `knowledge_mentions.ts:65–68,94–97` emits a title target such as `[[Protocols #2|research design]]`. The renderer at `knowledge_markdown.ts:95–117` calls `knowledge_md_frontmatter.ts:68–75`, which strips the fragment and can open a different note named Protocols. Use a stable note ID with the original visible text when a title contains reserved syntax or does not uniquely resolve to the intended note. Test navigation with both names present.

## Confirmed fixes

4. **Ask.** `main_doc_detail.ts:164–204` separates the request from Search. `main_native.ts:145–158,275–278` refreshes matching catalog answers on completion and preserves indexed locations. `main_tab_library.ts:76–114` checks library, settled query and available documents, and clears closed answers. `../e2e/looseleaf_search.spec.ts:129–162` checks late fallback content, foreign rows and an indexed page.

5. **Sidebar.** `knowledge_mentions.ts:20–36,55–60,82–93,137–153` protects `[@ye2022stochastic]`, bound keys and generated literature prefixes. `knowledge_obsidian.ts:353–361` gives each Link action a contextual name. `knowledge_styles.ts:172–187,247–272` lets the title shrink and wrap while the button retains its width. `../e2e/looseleaf_note_graph.spec.ts:6–53` checks width, Enter activation and the exact saved body. `../tests/unit/research_note_sources.test.ts:118–162` covers both directions, CRLF offsets and captured text.
