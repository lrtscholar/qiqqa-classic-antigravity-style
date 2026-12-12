# Research Studio Papers · Independent review, round 9

| Category | Score / 10 |
| --- | ---: |
| A Correctness | 8.6 |
| B Parity and lane promises | 9.0 |
| C Guardrails and security | 9.7 |
| D Data safety and sync | 7.6 |
| E Usability and accessibility | 9.1 |
| F Code quality and tests | 9.3 |

**Fail. One blocker and four major findings.** Every category must reach 9.5 with zero blockers. I reviewed `9d5cb04` against `58e3b46`, including `1dcd9d5`. TypeScript paths are relative to `apps/desktop/src/`.

1. **Blocker — A copy in another library silently erases a pinned clip and its note.** I opened Clipboard Stack in a second tab with a different library. In the first tab I copied a Reader passage, pinned it, added a unique note and saved. I verified that the second tab could read the saved pin and note in storage. Copying a passage from its own PDF replaced the entire stored stack. After reload the first library’s Evidence picker was empty. Only the second library’s clip survived. This reproduced with and without Web Locks.

   The shared store predates this branch. Each tab caches its own snapshot and writes it wholesale (`clip_stack_store.ts:21–33,56–65,101–105`). The library filter in `research_evidence.ts:60–64` cannot recover overwritten records. Serialize mutations across windows, merge independent clip changes by ID and preserve drafts on conflicts. Test pins, note edits and undo across libraries through reload.

2. **Major — Native PDF replacement can show old pages and misattribute annotations.** In a simulated desktop library I underlined and copied text from A, promoted B through Attachments, and confirmed the new content hash and filename. Papers still opened A in the warm Reader. After reload, A’s **Open p. 1** opened B with A’s underline on B’s words. A’s clip was enabled for Evidence.

   The engine keeps the document ID (`crates/folio-app/src/engine_attachments.rs:606–642`). The Reader cache distinguishes byte buffers but omits the native hash (`qiqqa_reader_loader.ts:41–64`, `pdf_reader.ts:48–57`). File identity checks cover browser files only (`pdf_file_details.ts:17–25`, `browser_library.ts:149–150`). Include the native content hash in cache keys, marks, clips and source links. Keep unverified historical marks separate.

3. **Major — Temporary evidence marks migrate between browser PDFs.** I followed a saved Matrix quote and had a peer promote a correction containing the same words. The replacement showed a “Quoted evidence” rectangle. I reproduced this locally from Papers → Capture → Evidence → Open source, then promoting and opening the correction via Attachments. The permanent underline stayed hidden.

   Pending quotes use only the paper ID (`reader_evidence.ts:13–22`). The Reader clears mismatched jumps but retains already displayed quotes across revisions (`qiqqa_reader.ts:83–113`, `qiqqa_reader_search.ts:50–56,73–93`). Bind pending quotes to library, paper and file. Check the tuple before every paint and discard superseded marks.

4. **Major — Erasing B’s highlight removes A’s Matrix excerpt.** I underlined the same page-one sentence in two distinct PDFs. The sync journal recorded separate file and annotation IDs. After erasing only B’s underline, promoting A again and reloading, A’s highlight remained but the saved Matrix cell was empty.

   The bus passes text and page to a writer that collapses matching lines. Removal matches the same text (`research_bus.ts:254–271`, `matrix_store.ts:325–334`, `research_bus_core.ts:417–428`). Track contributing file and annotation IDs per line. Retract the line only after its last contributor disappears.

5. **Major — Adding a page to a saved reading note breaks its link.** On an unchanged browser PDF I used Papers → New note, saved without a page, then edited the entry to add page 1. Evidence immediately reported a different PDF and removed the source action. The save omitted the file ID because the entry already existed (`research_dialogs.ts:360–366`, `pdf_file_details.ts:22–25`). Bind newly supplied locations to the displayed file after confirming it is still current. Preserve existing historical locations.

## Verification and limits

All 186 targeted Node 22 tests and 56 checked-in Chrome cases passed. The five round 8 browser reproductions passed, including warm and cold page-three jumps, restored filenames, peer focus, missed search updates and archived underlines. I also exercised comparison, keyboard focus, Matrix capture, colliding libraries, backup rollback, concurrent edits, cold EPUB retry and the 501-paper catalog.

Seven additional Chrome runs reproduced the findings above. I tested serially against production preview 45718 with disposable Mateo and Arthur profiles. Synthetic copy events left the system clipboard untouched. Native testing used a simulated Tauri bridge and local PDF responses. I did not run an installed desktop executable or the full suite.
