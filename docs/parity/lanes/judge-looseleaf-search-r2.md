# Scholar independent search review · Round 2

| Category | /10 | Evidence |
| --- | ---: | --- |
| A Correctness | 9.7 | Keyword and vector search are scoped. Page excerpts retain source text and location. |
| B Parity | 9.6 | Reader page activation, immediate Ask, accent folding and quoted phrases are wired. |
| C Guardrails and security | 9.8 | Both views suppress unknown records. The HTML safety checks pass with no baseline increase. |
| D Data safety and sync | 9.6 | Background sync preserves the current library’s action and its one-use handler. |
| E UX and accessibility | 9.5 | The input, focus and recovered matches survive catalog completion. Interim empty-state wording could improve. |
| F Code quality and tests | 9.6 | Strong isolation regression, browser coverage and 32 passing targeted Node tests. |

**Pass for the reviewed search changes.** Zero blockers, zero majors, one minor. Reviewed `bae835af`, `53366449` and `5460667b` on top of `cc8de520`. Frontend paths below start at `apps/desktop/src/`.

1. **Minor — temporary false empty result.** `qiqqa_dock_layout.ts:671–688` reports “No papers found” when all indexed hits await catalog hydration. `main_native.ts:188–193` correctly restores them once the catalog arrives. While catalog verification is pending, report that the library is still loading. If the catalog fails, explain how to retry. Keep unverified text hidden.

### Round 1 findings

- **Isolation resolved.** `crates/folio-store/src/documents.rs:245–256` loads live IDs for one library. `crates/folio-app/src/engine_ingest_search.rs:222–240,254–278` scopes BM25, widens the window when trash displaces live hits and restricts vectors before ranking. `qiqqa_dock_layout.ts:673–676` and `main_tab_library.ts:94` suppress unknown IDs.
- **Attribution resolved.** `crates/folio-app/src/engine_io_sync.rs:36–67` distinguishes page snippets from abstract and title text. `main_workspace.ts:446–447` and `qiqqa_library.ts:650` forward page numbers to Reader.
- **Catalog and input races resolved.** `main_native.ts:160–193` refreshes the sheet and preserves active drafts. `qiqqa_library.ts:597–600` flushes pending input and `main_tab_library.ts:100–103` closes the drawer only for a changed query.
- **Action preservation resolved.** `main_native.ts:360–363` now uses the sync priority check. `app_state.ts:499–513` associates the action with its library. `main_app_render.ts:101–105,156–159` restores that button and focus only if library and message still match.
- **Fallback matching resolved.** `main_doc_detail.ts:206–215` uses shared phrase parsing and accent folding. `qiqqa_lucene_help.ts:20–22` distinguishes Home and Ask from advanced filters.

### Verification

I ran five Node 22.24.0 suites serially covering full-text search, search integrations, research bus, Vite layers and HTML safety. The initial run caught a raw interpolation in `qiqqa_library_layout.ts:260`. After `5460667b` escaped the page value, **32/32 passed**.

I checked the integration logs. `int141pw.log` shows all eight search cases passing across novice and low-vision profiles. `int141cargo.log` shows 178 passing Rust tests including the original two-library regression with 52 foreign chunks, one deleted chunk, dense-only retrieval and page 9 text. The expanded 40-deleted-chunk test in `engine_ingest_search.rs:358–396` was reviewed in code after that run. Its execution and the packaged executable remain with integration. I ran no browsers or builds and edited no source files.
