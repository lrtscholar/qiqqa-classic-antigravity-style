# Zotero parity whole-merge review

Reviewed PR #50 at `de4fb55cb0062fe88adaee9cffc1ea2f985f059f` against `release/v2.0` at `a65c043`.

| Category | Score |
|---|---:|
| A Correctness | 9.1 |
| B Parity | 9.2 |
| C Guardrails and security | 9.6 |
| D Data safety and sync | 9.0 |
| E UX and accessibility | 9.3 |
| F Code quality and tests | 9.5 |

**Verdict · Further fixes required.** Zero blockers, three majors. The connector and browser collection fixes hold in the paths reviewed. The remaining majors arise where new features use the shell's current or partially loaded library as their data source.

## Findings

1. **Major · A saved auto-export can replace a bibliography with references from a different library.** `apps/desktop/src/auto_export_core.ts:7–25,55–63` records library, tag and smart-collection scopes without a library ID. `apps/desktop/src/main_cite.ts:76–82,381–399` resolves them against the current documents and schedules a rewrite on a model reload or changed document signature. An on-change Whole library export created while A is open therefore rewrites the same file with B's entries after a switch. The successful write at `apps/desktop/src/auto_export.ts:53–62` gives no indication that the scope changed. Persist the destination library with each rule, and resolve it through an explicit library source or pause while that library is inactive. Ask the user to confirm the scope of an existing rule whose library cannot be inferred. Verify that a switch alone leaves A's export bytes intact.

2. **Major · Zotero import follow-ups can lose annotations or retry into the wrong library.** The native command takes the library selected at invocation, then `apps/desktop/src/main_zotero_import.ts:104–125` hydrates whichever library is now active. If the user switched during the import, `:34–43` silently skips annotations for papers absent from that view. The conflict and linked-file retry actions at `:121–148` call the importer again using the library currently open. Keep the original destination in the report and carry it through every retry. Apply annotations and note references using the returned document IDs, fetching those records from the destination if needed. Report items that cannot be applied.

3. **Major · Native export and Everything search silently omit records outside the startup page.** The bootstrap command limits its records to 500 at `crates/folio-app/src/engine_desktop_docs.rs:23–36`. `apps/desktop/src/main_native.ts:62–78` uses that slice for the shell. Auto-export and pull export use it at `apps/desktop/src/main_cite.ts:68–82,266–290`. Everything requests native index hits, but `apps/desktop/src/quick_search_ui.ts:59–64` only scores documents already in the list supplied at `apps/desktop/src/main_tab_library.ts:33–41`. A returned hit outside the first 500 cannot appear. Zotero annotation application in finding 2 also misses records outside this slice with no library switch. Use a complete paged source or engine-side query for exports, and resolve visible search hits and imported annotation targets by ID. Add a fixture with its qualifying record beyond the bootstrap boundary. If an export's scope cannot be loaded completely, preserve its existing file and report the limitation.

4. **Minor · A browser move to Trash can report success after a failed save.** `apps/desktop/src/main_library_model.ts:86–92` moves papers in memory and ignores the result of `saveBrowserLibraryNow()`. `apps/desktop/src/main_library_actions.ts:28–39` then replaces the storage error with a success toast. Preserve the storage result and report whether the move is pending or saved.

## Verification

- Independently ran 77 focused Node 22 checks covering connector sessions, collections, Everything mode, Zotero layout, annotations, attachments, desktop calls, HTML safety and Vite layers. All passed.
- Reviewed the passing J1/J4 and J3 round-8 reports and the scoped connector and search rechecks. The team's 437 Windows workspace tests, earlier 44 integrated browser cases, and exact collection patch's eight Mateo and Arthur cases passed.
- Traced local endpoint token checks, versioned extension operations, atomic browser purge and cleanup, and user-installed CSL styles. The known upstream CSL formatting differences and live-adapter verification gaps remain documented.
- Exact-head all-persona CI [was in progress at review](https://github.com/lrtscholar/qiqqa-classic-antigravity-style/actions/runs/48599165391).
