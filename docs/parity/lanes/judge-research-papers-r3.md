# Research Studio Papers · Independent review, round 3

| Category | Score / 10 |
| --- | ---: |
| A Correctness | 8.8 |
| B Lane promises | 9.2 |
| C Guardrails and security | 8.9 |
| D Data safety and sync | 8.0 |
| E Usability and accessibility | 9.4 |
| F Code quality and tests | 9.4 |

**Fail. One blocker remains.** Both specific round 2 reproductions now pass. A separate path still silently erases reading notes. I reviewed `135885a` and tested production build 11 in disposable Chrome profiles with generated records. Paths below are relative to `apps/desktop/src/` unless marked otherwise.

1. **Blocker — Opening a record can erase another tab’s saved reading note.** In tab A I imported Alpha via BibTeX. In tab B I opened Papers, searched for Alpha and selected Annotations. In A’s classic Library I selected Alpha, opened Annotations, typed into Personal review comments, pressed Tab and added a tag with Enter. I verified `folio_qiqqa_doc_extra_v5` held the note. B found Alpha by its new tag but showed no notes. Clicking **Open record** in B replaced the stored comment with an empty string. Reload confirmed the loss. In a second run, importing unrelated Beta in B also erased Alpha’s note. The tag survived both runs.

   Extras load once (`app_state.ts:78–87`). The notification path refreshes IndexedDB records alone (`browser_library.ts:130–154`). Opening a paper updates its last-read date and writes the entire stale extras map (`main_research.ts:151`, `main_shell_actions.ts:345–347,159–167`). Import also writes that map (`library_import.ts:188`). Track a baseline for extras, update clean fields on peer changes and serialize a merge against current storage. Preserve unrelated annotations and report competing edits before overwriting either version. Test both sequences, including reload and an unsaved local comment.

2. **Major — A shareable bundle can include full book and scanned page text.** The dialog describes references, notes, highlights and annotations (`synthetic_pdf.ts:404–406`). The exporter copies remaining fields after dropping a few private ones (`bundle_archive.ts:16–26`). Before opening a simulated native EPUB I found no chapters in the download. After opening it, I found every chapter’s complete `plain_text` (`main_doc_detail.ts:33–34`). A separate PDF fixture confirmed OCR text and Deep OCR Markdown also survive export. Allowlist the advertised metadata and annotations. Exclude cached full text by default and test the downloaded JSON before and after reading.

3. **Major — An unopened EPUB’s chapter becomes a page in the archive.** Previewing the first download showed “Highlight · p. 3” for the same highlight that Papers and the second preview identified as chapter 3. The parser converts a book without cached text to a reference, and preview derives the unit from that converted type (`bundle_archive.ts:70–80`, `bundle_reader.ts:52–60`). A browser copy also uses that type for evidence (`research_dialogs.ts:209`). Keep the chapter locator independently of whether readable content exists. Test preview, browser save and evidence capture without embedded chapters.

4. **Minor — Preview presents an internal storage message as an abstract.** Both downloads displayed the BLAKE3 and Tantivy status under Abstract (`bridge.ts:560–562`, `bundle_reader.ts:56`). Reuse the placeholder filter in `research_papers_core.ts:49–56` for preview and archive search.

## Verified fixes and coverage

- A simulated native preview with a colliding ID and a foreign paper had no Save control. Closing it preserved the original reading note, sole Papers result and project membership. The native path now opens a separate viewer (`main_bundles.ts:131–155`). A cold native chapter 3 jump from Papers survived failure and retry (`main_tab_reader.ts:22–40`).
- Changed-row writes, refresh and transactional version checks protect tags (`browser_library.ts:289–308`, `browser_library_store.ts:133–182,201–252`). I inspected the Explorer’s independent capture controls and selection guard (`research_papers_detail.ts:80–107`, `research_papers.ts:109–122,384–391`).
- All 26 checks passed in `research_papers`, `browser_library_tabs` and `research_map` unit suites. The integrator separately reported 32 passing browser cases across two personas. I did not run the full browser suite or an installed desktop executable.
