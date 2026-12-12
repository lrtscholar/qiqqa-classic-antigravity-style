# Scholar independent search review · cc8de520 · Round 1

| Category | /10 | Evidence |
| --- | ---: | --- |
| A Correctness | 7.0 | Sheet requests are isolated by object identity, but the native query runs globally. |
| B Parity | 7.5 | Keyboard activation and grouping work. Scope, page provenance and phrase matching fall short. |
| C Guardrails and security | 7.0 | Escaped markup, local IPC and no new dependencies. Foreign titles and text can still appear. |
| D Data safety and sync | 9.0 | No new persistence or record writes. A native sync can erase a visible action and search draft. |
| E UX and accessibility | 8.4 | Labeled inputs, live status, real buttons, focus rings and responsive columns. Some valid results stay disabled. |
| F Code quality and tests | 8.6 | Useful race and escaping tests. The native mock only returns one current document. |

**Hold the preview for the isolation fix.** The pass bar is 9.5 in each category. Paths below start at `apps/desktop/src/` unless indicated.

1. **Blocker — foreign library text in the scoped sheet and drawer.** `main_doc_detail.ts:195–202` trusts `search_grounded_qa`. The existing route through `apps/desktop/src-tauri/src/cmd_ml.rs:70–79` and `crates/folio-app/src/engine_io_sync.rs:14` reaches `engine_ingest_search.rs:213–245` in that crate. It ignores `_library_id`, ranks global BM25 and vector candidates and does no live-library check. `qiqqa_dock_layout.ts:677–710` counts and prints unknown titles, snippets and sentences even when buttons are disabled. Scope retrieval before ranking and enforce live membership before extracting answers. Reuse `engine_ingest_search.rs:256–269` or equivalently constrain both sources. Test two libraries, a trashed hit and enough foreign matches to crowd out local results.

2. **Major — misleading page attribution.** `engine_io_sync.rs:35–46` builds sentences from titles and abstracts but assigns the index hit’s location. `qiqqa_dock_layout.ts:704–710` now prints that location under “Passages”. Activation at lines 664–666 and `main_workspace.ts:446–447` discards the page. Use actual page snippets and forward validated page numbers to `openDocInReader`, or label abstract extracts and omit the unrelated page.

3. **Major — large-library matches can remain disabled.** `qiqqa_dock_layout.ts:677–684` enables only loaded IDs. When the complete catalog arrives, `main_native.ts:179–188,210–213` skips refresh for a sole search tab. Hydrate live hits with the search or update the result nodes on catalog completion. Preserve drafts through background renders by including `cls-input` and `sp-global-search` in `main_native.ts:159–175,330`.

4. **Major — Ask can close its own answer.** `qiqqa_library.ts:580–599` leaves the 160 ms input timer running on Ask. A fast answer opens before `quick_search_ui.ts:89–92` applies that same query. `main_tab_library.ts:100–107` then unconditionally closes the drawer. Flush the timer on Ask and close only on changed queries. Test a click immediately after typing.

5. **Major — a LAN confirmation can remove Undo.** The research journal correctly saves before notifying at `research_bus.ts:347–352`. The existing LAN listener at `main_native.ts:355–358` still calls `setToast` directly, bypassing `app_state.ts:480–492`. Its subsequent render also recreates only text at `main_app_render.ts:101,144–146`. Route background success through the priority check and retain a valid action across same-library refreshes. Keep failures visible.

6. **Minor — fallback matching diverges from Library.** `main_doc_detail.ts:205–213` lowercases and splits on spaces, so “cafe” misses “café” and literal quote marks break phrase searches. Use `quick_search_core.ts:59–67,78–94` for folding and phrase parsing. Align Home help with supported syntax.

**Scope and checks.** Reviewed only the search, isolation and feedback behavior claimed by `docs/parity/lanes/looseleaf-search.md:3–9` in cc8de520, following existing dependencies to verify outcomes. Read both judge briefs, Z6 and the desktop search notes. Node 22.24.0 ran `fulltext_search.test.ts`, `search_integrations.test.ts` and `research_bus_core.test.ts` serially. All 18 passed. These cover adjacent logic. I inspected `apps/desktop/e2e/looseleaf_search.spec.ts:4–68` without running a browser or build. No source edits.
