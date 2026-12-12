# Zotero parity whole-merge review · Round 2

Reviewed PR #50 at `4e325af4c27f89380bc9a73e5ebc8b8142201901` against `release/v2.0` at `a65c043`.

| Category | Score |
|---|---:|
| A Correctness | 9.0 |
| B Parity | 9.2 |
| C Guardrails and security | 9.6 |
| D Data safety and sync | 9.2 |
| E UX and accessibility | 9.2 |
| F Code quality and tests | 9.5 |

**Verdict · Further fixes required.** Zero blockers, four majors. The prior auto-export library switch, import destination, initial Everything result and browser Trash failure paths were corrected. The cases below still affect real imports, editor requests and reading sessions.

## Findings

1. **Major · A reader tab opened from an older Everything result can switch to another paper after a background refresh.** `apps/desktop/src/main_tab_library.ts:34–38,71–79` promotes the found record into `state.docs`. A capture, watch-folder import or LAN refresh replaces that array with the first 500 records and drops the older open and selected IDs at `apps/desktop/src/main_native.ts:77–87,134–160`. The bound tab falls back to the newly selected paper at `apps/desktop/src/main_tab_reader.ts:14–19`. Refresh open and selected records by ID in the same library, and show an unavailable state for a missing bound paper. Test an out-of-page reader tab through a normal capture or sync refresh.

2. **Major · An attachment-list write failure hides a committed Zotero import.** `crates/folio-app/src/engine_io_sync.rs:273–301` commits the imported records and ops before creating and writing the optional JSON sidecar. An unwritable `imports` directory returns an error after that commit. `apps/desktop/src/main_zotero_import.ts:192–214` then skips notes, annotations, refresh and the import report. Return the committed outcome with a sidecar warning, keep the manual attachment-list save, and test failure after commit.

3. **Major · The P1 Cite as You Write picker omits older native references.** `apps/desktop/src/main_cite.ts:339–343,384–403` opens the picker with the current window's `state.docs` and later looks up formatted picks in that mutable array. `crates/folio-app/src/engine_desktop_docs.rs:98–111` supplies only the first 500 unless a separate workflow has promoted a record. Use the complete native source for picker search and retain the chosen records for the life of the request. Verify a formatted citation for an older paper that was never opened in the Library.

4. **Major · A saved pull export URL can return a different library after a switch.** The Citing settings offer reusable Whole library and tag URLs at `apps/desktop/src/cite_settings_ui.ts:312–354`. The builder and parser carry scope and format at `apps/desktop/src/cayw_core.ts:195–206` and `crates/folio-app/src/connector_cite.rs:289–302`. Each call uses whichever library is active at `apps/desktop/src/main_cite.ts:314–333`. Include the intended library in generated URLs and resolve that library explicitly. Preserve the active-library behavior for bare legacy URLs and describe it in settings. Test the same generated URL before and after switching libraries.

5. **Minor · A passive refresh can cancel a successful Create library switch.** `apps/desktop/src/main_actions.ts:55–64` awaits hydration of the new library before setting the success toast. If a background refresh starts before that hydration finishes, the newer token at `apps/desktop/src/main_native.ts:41–53` invalidates the requested switch and loads the previously active library. Give explicit switches precedence and report a switch only after the target is installed.

6. **Minor · The import report can overstate saved Zotero preferences.** `apps/desktop/src/main_zotero_import.ts:106–108,203–214` reports parsed tag colours and saved searches even after a local storage write fails. `apps/desktop/src/library_pro.ts:50–52` drops the smart-collection save result. Propagate both save results into the import counts and warnings.

## Verification

- Independently ran 83 focused Node 22 tests covering the export snapshot adapter, rule safety, CAYW, Zotero import and note storage, Everything, library model, layout, connector sessions and frontend guardrails. All passed. An independent scoped search review and an independent destination review also ran focused checks.
- Traced the native export pagination and library checks, imported document ID resolution, and IndexedDB Trash commit before the visible move. The `getDocExtra` merge preserves draft imports and avoids mutating saved extras during export normalization.
- The prior full CI matrix passed on `baf0887`. This review did not run or verify a full persona matrix or platform shell checks for the pinned commit.
