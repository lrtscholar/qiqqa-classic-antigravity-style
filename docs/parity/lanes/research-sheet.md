# Quick Sheet and Library downloads

This work brings the Quick Sheet repairs from `c9525f6` into Research Studio at `d50af81`. The implementation and unit tests are in `2963ad4`. The adjacent Zotero parity rows are Z4 bibliography creation and Quick Copy. This change covers file downloads and sending evidence to Sheet. It leaves the bibliography dialog and drag behavior unchanged.

| Area | Status | Behavior and files |
| --- | --- | --- |
| Workbook edits and transfers | Implemented | `office_store_lock.ts`, `office_file.ts`, `office_documents.ts`, `app_state.ts` and `main_actions.ts` serialize edits, allocate names from the latest saved workbook, and verify writes before opening a new sheet. A safe merge preserves a peer's prepended sheets only when the rest still matches the editor's comparison copy. |
| Editors | Implemented | `main_workspace.ts`, `split_workspace_state.ts`, `portal_window.ts`, `office_sheet_pane.ts` and `styles/studio.css` cover the main, split and popped-out Sheet views. The formula bar saves the original text before Apply. Late native calculations, imports and library fills must still match the mounted view. |
| Recovery | Implemented in Sheet | Retry, download or confirm discard after a conflict. `office_draft.ts` verifies one workbook and provides a device-local previous copy for Vault restore. The restore dialog, hydration and backup integration are handled separately in the shared Vault changes. |
| Library downloads | Implemented | `main_tab_library.ts`, `academic_office_and_stats_lab.ts`, `office_docx.ts` and `office_xlsx.ts` generate separate DOCX references and XLSX evidence files. Downloads preserve open documents, label samples and keep imported evidence as text. |

## Storage and recovery

Quick Sheet keeps the existing shared `folio_workbook_v8` key. The writer is `folio-workbook` with a digest of all saved bytes and a time recorded in IndexedDB. A draft download is a single `folio-office-draft` workbook with a checksum. The previous copy lives outside synced entries under `folio_office_previous/folio-workbook`. Quick Word and Writer Pro retain their existing library-specific data and locks.

An uncommitted edit remains in memory in its window. A crash or forced close can still lose it. Download the draft before discarding a conflict. A window can continue to show its original view of a peer's sheets until it reopens the workbook.

## Verification

- Node 22 passed 8/8 targeted checks in `tests/unit/research_sheet.test.ts` and 2/2 in `tests/unit/vite_layers.test.ts`, run serially. Cases include competing edits, deletes, duplicate names, queued saves, unreadable storage, refused and silently dropped writes, checksums, previous-copy rollback and inspection of both Office archives.
- `e2e/research_sheet.spec.ts` adds ten offline scenarios for two-window edits, simultaneous transfers with and without Web Locks, refusal and retry, draft recovery, actual download contents, a simulated delayed desktop calculation, and a popped-out editor. Chrome execution is reserved for the integrated branch. This lane did not run the native desktop, a production build or the full test matrix.
