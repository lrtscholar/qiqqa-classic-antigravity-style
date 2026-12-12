# Research Studio Papers and Reader · Independent review, round 12

| Category | Score / 10 |
| --- | ---: |
| A Correctness | 8.9 |
| B Parity and lane promises | 9.2 |
| C Guardrails and security | 8.3 |
| D Data safety and sync | 8.7 |
| E Usability and accessibility | 9.2 |
| F Code quality and tests | 9.3 |

**Fail. One blocker, two major findings and one minor finding.** Each category needs at least 9.5 and no blocker may remain. I reviewed `1594acf` against `51ef470` and the ledger at `d271556`. TypeScript paths start at `apps/desktop/src/`.

1. **Blocker — Save Markdown exports unrelated papers and copies on Cancel.** From Reader, I generated an annotation report for one paper with Abstract unchecked. Browser mode copied seven records, including six unrelated sample papers, their ratings and summaries. It omitted the selected quote. The desktop call sent just the library ID and title. When the simulated Save dialog returned Cancel, Folio copied the complete response, including a second paper's private annotation, to my memory clipboard. The pre-existing Markdown callback ignores the viewer's filters (`qiqqa_annotation_report.ts:464–467`, `main_workspace.ts:423–432`, `main_actions.ts:352–385`). The actual command queries up to 1,000 papers across the library (`../src-tauri/src/cmd_publish.rs:134–142`, `crates/folio-app/src/engine_desktop_library.rs:377–389`). Generate Markdown from the filtered report used for Word, disable empty exports and leave the clipboard untouched on cancellation or failure.

2. **Major — EPUB highlights can identify the wrong passage.** In chapter three I selected “same phrase” in paragraph two, where a claim was accepted. The recorded CFI correctly identified paragraph two. The highlight appeared in paragraph one, where the claim was rejected, even after reopening the chapter. A selection crossing paragraphs two and three reached the vault bridge but never appeared. The renderer discards the measured endpoints and searches for the first text node containing the quote (`epub_reader.ts:78–103`, `qiqqa_reader_epub.ts:39–56,128–132`). Render every text segment in the saved range under one mark ID. For older marks, require an unambiguous match.

3. **Major — Failed native inserts remain indistinguishable from saved highlights.** I rejected only the second insert for a two-page underline. Folio warned about the failed write. After reload, Papers offered both highlights for Capture. Only the first had a vault ID, leaving the second absent from the native report with no visible retry. Reader adds both marks immediately and persists both before checking whether every insert succeeded (`qiqqa_reader_interactions.ts:118–129`, `main_reader_annotations.ts:27–54`). Commit the selection together or retain a visible, retryable pending state for each failed mark. Retry only unconfirmed entries.

4. **Minor — One underline counts as two.** In both browser and simulated desktop mode the report showed “Highlights (2)” above one item. The heading adds the margin notes to the visible highlights even when those notes are hidden (`reader_annotation_changes.ts:50–65`, `qiqqa_annotation_report.ts:420–444`). Count the entries actually rendered.

## Round 11 verification

All eight original failures were fixed in the tested scenarios. Matrix Undo restored the Reader quote, file, page and verification, and kept unsupported model answers blocked through reload and revision. A separate replacement and 22 consecutive Undo operations also restored the exact saved cell (`matrix_authorship.ts:126–170`). Both pop-outs rendered selectable page-three text and rejected invalid links (`saved_reader_pdf.ts:12–36`, `split_pane_doc.ts:44–70`). EPUB controls passed spine indexes 0 and 2 with intact CFIs. Chapter 19 of three produced a warning and could be corrected after reload (`qiqqa_reader_loader.ts:41–64`). Native erasure waited for receipts, compensated a failed local write and restored exact IDs on Undo (`main_reader_annotations.ts:89–146`). Active and archived pins survived private recovery and reconnected only to matching files. Copy included “pp. 1–2”. Pin stayed visible during pointer movement and refused a stale peer write (`browser_library_store.ts:307–395`, `reader_clip_events.ts:72–75`, `reader_portals.ts:404–426,539–554`).

**Checks.** All 22 targeted production Chrome checks passed, 15 in Mateo and seven in Arthur. Five additional Chrome probes covered extended Undo, EPUB placement, failed insertion and both report paths. All 60 focused Node tests passed. The scoped whitespace check was clean. I used a single worker, disposable browser state, synthetic documents, loopback production assets, simulated desktop commands and an in-memory clipboard. I inspected Rust statically. No rebuild, full suite or installed executable ran in this review.
