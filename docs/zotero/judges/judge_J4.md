# Judge J4: lanes Z6 (search, feeds, OpenURL, local API, MCP) and Z7 (Zotero import, Zotero-familiar layout)

Checks run: `search_integrations` (9/9), `feeds_openurl_api` (5/5), `zotero_import` (5/5), `zotero_layout` (7/7) unit tests; `cargo test -p folio-import-zotero` (19/19); `cargo test -p folio-app local_api` (6/6). All pass.

| Category | Z6 | Z7 | Lane score |
|---|---|---|---|
| A Correctness | 8.8 | 8.0 | 8.3 |
| B Parity | 8.8 | 8.2 | 8.5 |
| C Guardrails and security | 8.2 | 8.8 | 8.4 |
| D Data safety and sync | 8.6 | 6.8 | 7.4 |
| E UX and accessibility | 8.8 | 8.0 | 8.4 |
| F Code quality and tests | 8.8 | 8.4 | 8.6 |

**Verdict: does not pass** (every category is below 9.5).

## Findings

### Blocker

1. **Import keeps every PDF of the library in memory.** `crates/folio-import-zotero/src/import.rs:395-398` saves the full bytes of every primary PDF in `primary_att` (`(kind == DocKind::Pdf).then_some(bytes)`). They stay there until `import_annotations` runs. For a 5,000-PDF library that is many GB, so the app can run out of memory. **Fix:** build `PdfPages::from_pdf_bytes` right away, and only for attachments that have rows in `itemAnnotations`. Keep the page geometry, not the bytes.

2. **The live `zotero.sqlite` is opened, not a copy.** `import.rs:177` opens the database in place with `SQLITE_OPEN_READ_ONLY`. By default Zotero holds an exclusive lock on its database while it runs. With Zotero open, the import fails with a raw "sqlite error: database is locked". There is no hint to close Zotero, and `main_zotero_import.ts` has none either. When it does work, the long read holds a shared lock, which can make Zotero's own writes fail. The brief promised a read-only copy, so a running Zotero is not disturbed. **Fix:** copy `zotero.sqlite` (plus `-wal`/`-journal` if present) to a temporary folder, or use `file:…?immutable=1`, and open that. Map SQLITE_BUSY/LOCKED to "Close Zotero and try again."

### Major

3. **Re-import silently overwrites the user's edits.**
   - Notes: `knowledge_actions.ts:568` (`{...old, ...n}`) replaces the body and folder of imported notes the user edited in Folio.
   - Annotations: `zotero_import_core.ts:99,109` overwrite edited comments and colours on imported annotations.
   - Item fields: `import.rs:330-346` replace the title, creators, abstract, DOI and the whole `csl_json`, so Folio-side CSL edits are lost.

   **Fix:** store a hash of the last imported content (note frontmatter, annotation field, `custom.zoteroHash`). Only update when Folio's copy is unchanged since the import; otherwise keep Folio's copy and list it in the report as a conflict.

4. **Re-import is not op-idempotent.** `import.rs:412-418` pushes `UpsertDocument` for every item on every run, with `modified_at_ms = now`. That contradicts the ledger's "ops already present are not re-emitted". It grows the op-log and, through last-write-wins, overwrites edits made on other devices. **Fix:** compare against `prior` and emit only when a field changed.

5. **A failed import leaves store rows that never sync.** `import.rs:373` uses `fs::read(&path)?`, so one unreadable linked PDF (for example permission denied) aborts the whole import. Earlier `upsert_document`/`add_document_tag` writes (`import.rs:412,474`) are already in the store, but `engine_io_sync.rs:258-259` appends ops only after success. Those rows never reach other devices. **Fix:** skip unreadable files with a report entry, and wrap the store writes in a transaction that is committed together with the ops.

6. **The "read-only" local API token also unlocks connector writes.** `local_api.rs:577` checks the same connector token that `connector.rs:511` accepts for `POST /connector/saveItems` when there is no Origin header (`connector.rs:160-163`). Any script or MCP client handed the token can therefore add items whatever "Allow write" says. The `/folio/` export routes also serve data while the API is "off". The settings text (`integration_settings_ui.ts:64`) and `MCP.md` promise read-only by default. **Fix:** give the local API its own token (shown in this section), or refuse connector write routes from clients without the extension header and Origin, and say in the UI that the token grants connector access.

7. **The Zotero layout hides Z6 search features.** `zotero_layout_ui.ts:83` has a bare `#lc-quick-search`: there is no `#lc-search-mode` menu and no Advanced button (only `qiqqa_library_layout.ts:126,138` has them). The "Folio tools" menu (`:280-305`) and the palette have no Advanced search entry either. So in this layout, Everything mode and the condition builder are unreachable, even though Zotero's own search box has a mode menu. The placeholder always says "All fields and tags". **Fix:** render `quickSearchModeSelectHtml` and an Advanced button in the toolbar, and set the placeholder from the current mode.

8. **The import runs on the UI thread.** `src-tauri/src/cmd_connector.rs:121` `import_zotero_local` is a sync command, which runs on the main thread in Tauri v2. It also holds the engine lock while copying every PDF, so the window freezes with no progress. **Fix:** make it `async` with `spawn_blocking` and emit progress events.

### Minor

9. **`addNote` reports success before anything is saved.** `main_local_api.ts:78-82` returns `true` before the fire-and-forget `appendQuickCaptureToVaultLazy` saves. The note has empty `citekey` frontmatter and no `docId`. Without a citekey it is not linked at all (`local_api_core.ts:256`), and `GET /notes` will not return it until the mirrors refresh. **Fix:** await `upsertVaultNotes` with `frontmatter.docId`, as `zotero_layout_ui.ts:318` does.

10. **`addTags` leaves unsaved tags in the UI.** `main_local_api.ts:72` changes `d.tags` before persisting. When the save fails, the in-memory tags stay. **Fix:** roll back on `!saved`.

11. **Full text for one item can come back empty.** `local_api_core.ts:213` takes the top 200 hits across the library and then filters to `item`, so passages from that item can be missed. **Fix:** pass the item to the index query.

12. **The MCP tool list changes without notice.** `apps/cli/src/mcp.rs:366` declares `listChanged: false`, but the tool list depends on the live allow-write switch. Batches are accepted even when 2025-06-18 is negotiated (that revision removed batching). **Fix:** declare `listChanged: true` and send `notifications/tools/list_changed`, or fix the list at `initialize`. Reject batches for 2025-06-18.

13. **Feed downloads do not check the resolved address.** `feed_fetch.rs:203` checks host names only, so an approved name that resolves to a private address is still fetched. **Fix:** resolve first, refuse loopback, private and link-local addresses, and connect to the checked address.

14. **The browser full-text store is never cleaned.** `fulltext_search.ts` does not remove entries for deleted papers. **Fix:** prune keys not in `docs` when building the index.
