# Judge J4r3: lanes Z6 and Z7, round 3

Checks run (all pass): `cargo test -p folio-import-zotero` (34/34); `folio-app zotero` (9, including `a_commit_that_fails_after_the_ops_were_written_takes_the_ops_back`, `a_half_written_batch_is_taken_back_with_the_rows` and `trash_moves_are_logged_with_the_rest_of_the_import`); `folio-app local_api` (9); `folio-store blob` (5). Unit tests: `fix_round2_f4` 4/4, `fix_round1_f4` 6/6, `zotero_import` 8/8, `zotero_layout` 7/7, `search_integrations` 9/9, `feeds_openurl_api` 6/6. `src-tauri` is still not compiled here. I checked the `choices` parameter and the start-up clean-up call by hand: the serde names match what the TypeScript sends (`library_id`, `key`, `field`, `take_zotero`). Since round 2, Z6 code has only had `cargo fmt` changes, plus the round-2 F3 CAYW formats, which belong to another lane.

## Round-2 findings

| # | Status | Evidence |
|---|---|---|
| 1 import.rs too long | Fixed | `import.rs` is now 936 lines; `primary.rs` 190; `merge.rs` 474. No Z6 or Z7 file is over 1,000 lines. |
| 2 Op-log not rolled back | Fixed | `engine_io_sync.rs:268-341`. Trash ops are built directly (`:353-398`); `append_then_commit` appends once, then commits, and on any error cuts both logs back (`cut_log_back` :462). There are tests for an injected commit failure and for a core-log failure after the extension log was written. If the app crashes between the append and the commit, the own-device log is replayed (`replay_ops_into_store` lists `ops-*` including this device's), so the rows come back. |
| 3 Copy not private | Fixed | `files.rs:43-84`: a new 0700 folder (not recursive), files created 0600 with `create_new`, a locked lock file, removal on drop, stale-folder sweep before each import and at start-up (`src-tauri/src/lib.rs:169`). There is a test of the modes. |
| 4 One CSL bucket | Fixed | `merge.rs:296-317` hashes each variable separately. Hashes from round 1 are upgraded when they still match (`upgraded_hashes` :236). The three-way merge keeps Folio-only edits without reporting them. The test shows that editing the volume no longer holds back the pages. |
| 5 Old imports / no way out | Fixed | `REASON_NO_FINGERPRINT`. The report says "imported before Folio kept import fingerprints" (`zotero_import_core.ts:372-379`). Each conflict has "Use Zotero's version" / "Keep Folio's" buttons, and there are buttons for all (`zotero_import_ui.ts:55-65`). Keep stores Zotero's current hash, and the test shows the next import is quiet until Zotero changes the field again. |
| 6 Torn copy | Fixed | `files.rs:219-260`: a size and mtime fingerprint of the db, `-wal` and `-journal`, then `quick_check`, with CORRUPT/NOTADB counting as torn; one retry, then plain words. Tested. |
| 7 Token file mode | Fixed | `local_api.rs:103-120` opens the file with mode 0600 and narrows the mode of an older file. |
| 8 Two imports | Fixed | UI flag (`main_zotero_import.ts:58,84-95,160-175`) and a per-store Rust guard (`import.rs:34-60`). Tested. |
| 9 Blob fsync | Fixed | `blob.rs:44-51,86` sync the file before the rename; `durable_rename` syncs the folder. |

## Scores

| Category | Z6 | Z7 | Lane |
|---|---|---|---|
| A Correctness | 9.6 | 9.6 | 9.6 |
| B Parity | 9.5 | 9.5 | 9.5 |
| C Guardrails and security | 9.6 | 9.6 | 9.6 |
| D Data safety and sync | 9.6 | 9.5 | 9.5 |
| E UX and accessibility | 9.5 | 9.5 | 9.5 |
| F Code quality and tests | 9.5 | 9.5 | 9.5 |

**Verdict: passes** (every category is at least 9.5). Nothing below blocks it.

## New findings (all Minor)

1. **Cutting the log back can leave a peer's read position past the end of the file.** `engine_io_sync.rs:462-470`. If the commit fails after `append_batch` fsynced a frame, and a cloud-sync client (Dropbox or Syncthing) uploads the log in that short window, a peer's watermark is set past `old_len`. The log is then cut back, so this device's next append starts at `old_len`. The peer then reads from the middle of a frame (`read_frames_from` returns CorruptFrame) or skips frames. This is rare: it needs a commit failure and an upload within milliseconds. **Fix:** on failure, do not cut the log. Append compensating ops instead (`SoftDeleteDocument`/purge for the rows that were never committed). Or write the batch to a staging file and rename or concatenate it after the commit.
2. **`.incoming-*.tmp` files are never cleaned up.** `blob.rs:68-70`. When the app is killed while a PDF is being streamed, the partial copy stays in the blob root, and it can be several GB. **Fix:** at `BlobCas::open`, remove `.incoming-*` files older than a few minutes.
3. **"Keep Folio's" on one item re-imports the whole library.** `main_zotero_import.ts:132-136`. The database is copied again and every attachment is streamed and hashed again, just to store one hash. On a large library, settling conflicts row by row takes minutes per click. **Fix:** add a light command that rewrites `custom.zoteroHash[field]` (Keep) or copies the field from the last outcome (Use Zotero's). Or have one click settle every visible conflict of that item.
4. **`write_private_file` is not atomic.** `local_api.rs:103-120` truncates the file, then writes it. A crash in between leaves an empty `local_api.json`, the token is regenerated, and every script or extension that was set up stops working. **Fix:** write to a 0600 temp file in the same folder, fsync it, then rename it.
5. **Small race in the stale-copy sweep.** `files.rs:57-58` and `:96-103`: the lock file exists for a moment before `lock()` is called. A second Folio process sweeping at that moment gets `try_lock` and removes a live folder. **Fix:** create and lock the lock file under a temp name, then rename it to `lock`. Or treat folders younger than 60 seconds as live whatever their lock state.
6. **Test and style nits.** `fix_round2_f4.test.ts:100-108` only checks source text with regexes; it does not run the report's actions with a fake `resolveConflicts`. `knowledge_actions.ts:594` lost its indentation (`if (!state.obsidian.folders…` at two spaces inside the loop). **Fix:** render the report in the DOM test harness and click "Keep Folio's for all". Re-run prettier.
