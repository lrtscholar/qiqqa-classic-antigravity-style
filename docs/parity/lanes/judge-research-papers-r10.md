# Research Studio Papers · Independent review, round 10

| Category | Score / 10 |
| --- | ---: |
| A Correctness | 8.5 |
| B Parity and lane promises | 8.9 |
| C Guardrails and security | 9.7 |
| D Data safety and sync | 8.3 |
| E Usability and accessibility | 9.1 |
| F Code quality and tests | 9.1 |

**Fail. One blocker, five major findings and one minor finding.** Each category must reach 9.5 with zero blockers. I reviewed `25e8a16` against `51ef470`. TypeScript paths are relative to `apps/desktop/src/`.

1. **Blocker — A temporary highlight permanently removes a saved Matrix source.** In Reader, I sent a selection to Key Quantitative Metric, underlined the same passage and erased the underline. After reload the manual text remained. Its source quote, page and file ID had disappeared. Repeating with a seeded checked local-model answer erased the saved passage and model label. Papers then offered the answer as “Verified matrix” and Evidence retained “Needs checking” but lost the model attribution. A shared cell needs separate source records for each contribution. Preserve the original quote, review status and origin, and restore its jump when it stands alone again (`matrix_highlights.ts:48–64,67–85`, `research_papers_core.ts:258–283`).

2. **Major — Explicitly saving an identical passage from another PDF can have no effect.** I sent page one of A and then the corresponding selection in a correction with different bytes to the same Matrix column. Both actions reported success. After reload, only A's file ID survived. Papers showed “different PDF” without a jump or Capture. `matrix_store.ts:375–390` returns success for matching text before comparing files. Include file and page in duplicate checks, preserve multiple origins and expose a source choice when needed.

3. **Major — The first underline after switching files can miss the Matrix.** The repeated-words test in both profiles saved B's highlight but the Matrix had only A's contributor after eight seconds (`../e2e/browser_primary.spec.ts:681–685`). Each observation restarts a 350 ms timer. A batch containing the promotion and new annotation skips every annotation change (`research_bus.ts:168–189`, `research_bus_core.ts:163–165`). Processing those snapshots separately produced an add event. Waiting 900 ms before the second underline also let the entire test pass. Establish the new file baseline at promotion and queue subsequent changes independently.

4. **Major — Pinned figure portals bypass the desktop save and follow the wrong browser file.** The simulated desktop showed my pin until reload. The browser still displayed its page-two figure caption on a one-page replacement after reload. Native metadata writes omit portals (`reader_portals.ts:266–273`, `main_shell_actions.ts:196–257`). No TypeScript caller invokes `pin_document_portal`. The engine test calls it directly (`crates/folio-app/src/tests_attachments.rs:558–560`). Browser promotion copies the old portal list (`browser_library_store.ts:399–401`). Save against the displayed file before reporting success, hydrate the actual target instead of page one (`main_doc_detail.ts:65–73`), and scope browser pins by PDF ID.

5. **Major — A highlight across a page break becomes two inaccurate citations.** I selected two sentences across a page break. Both Papers cards and both verified Matrix lines contained the whole selection, each attributed to just one page. Capturing page two sent both sentences to Evidence. The Reader also sends only the first page’s rectangles for native storage (`qiqqa_reader_interactions.ts:140–144,226–243`, `research_papers_core.ts:212–215`). Keep one page range with per-page geometry or save the exact text and coordinates separately for each page.

6. **Major — A checked reading note can jump to a different page without warning.** After Reader measured one page, I saved a note with “Source checked” and page 19 in Papers. Its Evidence link silently opened page one. The editor allows up to ten million pages and Reader clamps the number (`research_dialogs.ts:305,360–379`, `qiqqa_reader.ts:168–174`, `qiqqa_reader_loader.ts:64–69`). Preserve a printed locator as text, warn when it exceeds the measured file length and avoid offering an invalid jump.

7. **Minor — The native regression test expects one matching clip.** A Reader copy and an underline produced separate provenance links and two correctly disabled choices. A strict locator failed (`../e2e/browser_primary.spec.ts:790–795,818–819`, `clip_stack_capture.ts:12–19`). Match by clip ID and check each result. Before synthetic copy, assert the selected text in the rendered layer (`../e2e/browser_primary.spec.ts:131–141`).

## Verification and limits

All 159 targeted Node 22 tests and the scoped diff check passed. I ran pinned Playwright cases serially in disposable Chrome against production preview 45764 using an in-memory harness. The initial Mateo and Arthur run passed 49 of 54 cases. Both profiles missed the second Matrix contributor. Two synthetic copies timed out and the native test hit the strict locator above. The browser copy passed on retry. The native retry reached the same strict locator.

The previous cross-library blocker passed in both profiles with and without Web Locks and storage events, including pins, notes and undo through reload. Page-three jumps, backup recovery, competing edits, keyboard focus, narrow comparisons and first-page additions to saved notes passed. Follow-ups passed the 501-paper catalog, cold EPUB retry, warm and cold native swaps, disabled old clips and restored marks. The delayed Matrix run also confirmed erasing B preserves A and temporary marks stay with their file.

I blocked external requests, used synthetic copies and simulated Tauri with local PDFs. I did not build, run Rust, launch the installed app or run the full suite.
