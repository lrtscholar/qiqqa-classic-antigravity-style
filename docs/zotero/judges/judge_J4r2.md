# Judge J4r2: lanes Z6 and Z7, round 2

Checks run (all pass): `cargo test -p folio-import-zotero` (26/26), `folio-app local_api` (9), `connector_cite` (8), `zotero` (6, incl. `a_failed_import_leaves_no_rows_behind`, `every_imported_row_is_logged_and_a_re_import_logs_nothing_new`), `folio-citations feed` (6), `folio-cli` MCP (8), `folio-store blob` (5); unit tests `fix_round1_f4` 6/6, `search_integrations` 9/9, `feeds_openurl_api` 6/6, `zotero_import` 8/8, `zotero_layout` 7/7. `src-tauri` is not compiled here. I checked the `import_zotero_local` signatures by hand (`cas()`, `BlobCas: Clone`, `Emitter`, `Arc<Mutex<StudioEngine>>`), and they look right.

## Round-1 findings

| # | Status | Evidence |
|---|---|---|
| 1 PDFs in memory | Fixed | `files.rs:118-150` streams files through `put_reader`. Only annotated PDFs are read, and only their geometry is kept. |
| 2 Live sqlite | Fixed | `files.rs:71-98` copies the database plus `-wal`/`-journal`, maps BUSY/LOCKED/sharing violation to "Close Zotero…", and has a test with an exclusive lock. See also #5 and #6 below. |
| 3 Re-import overwrote edits | Fixed (coarse) | `merge.rs` hashes each field. Notes and marks are merged in `import_merge_core.ts`, and conflicts appear in the report. See also #4 below. |
| 4 Ops re-emitted | Fixed | `import.rs:636-648` writes and logs only when something changed. |
| 5 Abort / rows without ops | Fixed, with a new problem the other way round | Unreadable files are skipped. Store writes run in a transaction (`engine_io_sync.rs:270-281`). See new #2. |
| 6 Shared token | Fixed | `LocalApiSettings::token`; `cite_access` separates the extension from scripts; `/folio/` answers 403 while the API is off. |
| 7 Layout hid search modes | Fixed | `zotero_layout_ui.ts:85-89`, the Folio tools entry `:286`, and the palette `:666`. |
| 8 UI thread | Fixed (not compiled) | `cmd_connector.rs:133-163` uses `spawn_blocking`. The lock is held only to write. Progress events are emitted. |
| 9 addNote | Fixed | `main_local_api.ts:79-89` saves the note, then refreshes the mirror. |
| 10 addTags | Fixed | Rolls back when the save fails (`:70-78`). |
| 11 Per-item full text | Fixed | `indexQueryForDoc` with required terms; Rust test. |
| 12 MCP listChanged / batches | Fixed | `mcp.rs:395,451-464,481-492`. The notice is sent before the next request, not right away. That is acceptable over stdio. |
| 13 Feed IP checks | Fixed | `PublicOnlyResolver`, no proxy, every redirect hop checked; the only fetch path. |
| 14 Browser index pruning | Fixed | `staleIndexKeys` runs when the index is built. |

## Scores

| Category | Z6 | Z7 | Lane |
|---|---|---|---|
| A Correctness | 9.6 | 9.3 | 9.4 |
| B Parity | 9.5 | 9.2 | 9.3 |
| C Guardrails and security | 9.6 | 9.3 | 9.4 |
| D Data safety and sync | 9.6 | 9.2 | 9.3 |
| E UX and accessibility | 9.5 | 9.3 | 9.4 |
| F Code quality and tests | 9.5 | 8.8 | 9.0 |

**Verdict: does not pass** (no category reaches 9.5 at lane level). Z6 alone passes. Z7 is close but has the issues below.

## New findings

### Major

1. **`crates/folio-import-zotero/src/import.rs` is 1,125 lines.** It was 903 before the fix round, and the guardrail is under 1,000. Almost all of it is production code (the test module starts at :1112). **Fix:** move `merge_fields`, `comparable` and the primary-file selection (`:446-524`, `:578-632`) into `merge.rs` / a new `primary.rs`.

2. **The op-log is written inside the store transaction but cannot be rolled back.** `engine_io_sync.rs:305-318` appends every op to the `ops-`/`opsx-` files, which are fsynced right away (`oplog.rs:85-113`). It then calls `soft_delete_document` / `trash_collection`. If one of those calls fails, or `commit` fails (`:278`), the store rolls back. The logged `UpsertDocument`/`AddTag` ops stay, so other devices create documents this device does not have. **Fix:** collect every op, including the trash ops (build them yourself instead of calling `soft_delete_document`, which appends at once). Do all store writes, then append the ops once, then commit. If that single append fails, roll back.

### Minor

3. **The private copy is not private.** `files.rs:78-82` makes the folder under `temp_dir()` with default permissions, and `fs::copy` keeps zotero.sqlite's mode (usually 0644). On a shared Linux/macOS machine, other users can read the whole library while the import runs. If the app is killed, the copy stays behind. **Fix:** use `tempfile::Builder::new().prefix("folio-zotero-import").tempdir()` (0700). Also remove leftover `folio-zotero-import-*` folders at start-up.

4. **The `"csl"` field is one bucket.** `import.rs:505-511` hashes all other CSL fields together. `csl_item.ts:510` (`applyItemToDoc`) replaces the whole `csl` object on any Folio item edit, including the title. One Folio edit therefore stops every later Zotero change to volume, pages, URL and so on. The report then shows "other fields" on every run. **Fix:** hash each CSL key separately, as `merge.rs` already supports.

5. **Older imports become permanent conflicts with the wrong explanation.** `merge.rs:97-104` stores no hash when none existed before. Every later import then reports the same conflict and never applies Zotero's value. `zotero_import_ui.ts:43` tells the user "you had edited them in Folio", which may be false. There is also no "Use Zotero's version" action. **Fix:** in this case say "imported before Folio kept import fingerprints". Add a per-row or bulk "Take Zotero's version" button that re-runs the import with those keys forced.

6. **A torn copy can go unnoticed.** `files.rs:82-87` copies the database and then the journal/WAL, not atomically. Only CORRUPT/NOTADB errors are caught. A copy taken in the middle of a write can parse cleanly but mix states. **Fix:** compare size and mtime before and after the copy (retry once if they changed). Run `PRAGMA quick_check` on the copy before reading it.

7. **The token file is briefly readable by other users.** `local_api.rs:96-100` writes `local_api.json` with the default mode first, and only then runs `chmod 0600`. **Fix:** open it with `OpenOptions::mode(0o600)` (Unix) before writing.

8. **No guard against a second import at the same time.** `main_zotero_import.ts:55` lets a second `runImport` start while the first is still preparing. Both copy the whole library, and the second one's report counts are confusing. **Fix:** keep a module-level "import running" flag. While it is set, disable the menu entry or show "An import is already running."

9. **Copied blobs are not fsynced.** `blob.rs:64-82` flushes and renames without `sync_all`. After a crash, a blob named by its hash can be empty or truncated, and the import has already recorded that hash. **Fix:** call `out.into_inner()?.sync_all()` before the rename.
