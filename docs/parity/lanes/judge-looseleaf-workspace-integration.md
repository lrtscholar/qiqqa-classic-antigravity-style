# Independent review of the combined Windows development preview

| Category | /10 | Evidence |
| --- | ---: | --- |
| A Correctness | 9.2 | A late catalog invalidates the visible Notes graph. Search recovers indexed hits but misses new rows after fallback. |
| B Workflow parity | 9.4 | The new paper views share navigation and source identities. Delayed library loading can interrupt the journey back to a paper. |
| C Guardrails and security | 9.8 | Live-library filtering, escaped text, isolated compiled images and a results-only print surface. |
| D Data safety and sync | 9.4 | Paper ownership and recovery actions are guarded. A graph pin can look saved when no save occurred. |
| E UX and accessibility | 9.5 | Keyboard endpoints, responsive controls, status regions and loading feedback. |
| F Code quality and tests | 9.6 | Meaningful browser and native regressions. The longest changed TypeScript source has 983 lines. |

**Hold at `6352c8d` for the Windows development preview.** One major and one minor integration finding. The threshold is 9.5 in every category. This review covers `ec59af0..6352c8d`, including `7e5a137`, and the Publisher test now in `a5497fb`. No release decision. Frontend references start at `apps/desktop/src/`.

1. **Major — Notes graph becomes unresponsive when the full catalog arrives.** Open the graph on the initial page of a large desktop library, alone or beside Search. Let the full catalog finish after the other startup redraws. `main_workspace.ts:208–215` captures the original document array. `main_native.ts:102–103,144–145,180–193,215–218` replaces it and updates Search in place, leaving the graph mounted. `research_bus.ts:161–166` only records a baseline. The graph's current-view guard now rejects filter changes, navigation and pins at `knowledge_obsidian_wiring.ts:864–866,905–916,925–948`. `knowledge_graph_view.ts:308–315` marks a node pinned before the rejected save. The shell's stale context predates this diff. The new handlers now drop all these actions. Refresh the affected Notes pane with the new catalog while retaining the current view, link query and neighboring drafts. Test with the delayed catalog from `../e2e/native_library_fixture.ts:105–127`, then follow a link and verify a pin after reopening.

2. **Minor — Fallback search can incorrectly finish empty.** Fail the native index query for “archived” before completing that same fixture. `main_doc_detail.ts:203–222` scores only the initial records. `qiqqa_dock_layout.ts:676–697` says it is checking the rest, but completion filters the old hits without scoring “An archived study.” Recompute catalog results against the submitted query on completion while preserving the next draft. The indexed path correctly withholds unknown text and restores verified results.

## Earlier limitations that still affect handoffs

3. **Minor — Incomplete desktop DOCX bibliography.** After a failed catalog read, `main_publish_view.ts:320–340` can submit only the initial rows. `crates/folio-app/src/engine_io_sync.rs:138–164` validates those IDs but cannot include omitted rows. Reuse the loading and error check at `main_tab_library.ts:48–50` before formatting a copy.

4. **Minor — The native import confirmation still names a provisional key.** For an undated “Reading” by Smith, `crossref_core.ts:56–70` proposes `@smithreading`, while `crates/folio-app/src/engine_desktop_docs.rs:975–990` assigns `@smith2026reading`. `main_journal_import.ts:63–83,143–149` displays the former. Use the returned record's key or omit it. The new Scholarly cards and printouts already omit it.

## Verification

I read the five requested final reviews and traced the integrated code. Both earlier source findings remain resolved. Evidence and Ideas escape imported text separately from the source link. The graph, backlinks and library counters use the same resolver at `note_sources.ts:136–171`, `knowledge_graph_model.ts:48–88`, `knowledge_obsidian.ts:130–155` and `main_library_model.ts:53–60`. Publisher rechecks selected identities at `main_publish_view.ts:522–542`. The test at `../e2e/looseleaf_publisher.spec.ts:6–63` switches through Scholarly, checks actual Word XML and simulates compilation. Scholarly isolates print content at `qiqqa_web_browser.ts:125–151,406–410`.

The supplied logs record 15 graph and Scholarly cases, 12 Search and Publisher cases, 1,544 Node tests and 178 Rust tests passing. The Search run predates the extra loading assertions. The findings above are source traces. I ran no browser, compiler or test suite and did not assess packaging, CI or native dialogs.
