# Research Studio Papers · Independent review, round 11

| Category | Score / 10 |
| --- | ---: |
| A Correctness | 8.6 |
| B Parity and lane promises | 8.9 |
| C Guardrails and security | 9.7 |
| D Data safety and sync | 8.2 |
| E Usability and accessibility | 9.0 |
| F Code quality and tests | 9.1 |

**Fail. One blocker, six major findings and one minor finding.** The bar is 9.5 in each category with zero blockers. I reviewed `1396f65` against `51ef470`, plus the documentation and export regression at `800a90d`. TypeScript paths are relative to `apps/desktop/src/`.

1. **Blocker — Undo drops provenance and bypasses model review.** In the full Matrix, append a space to the Key Quantitative Metric sent from Reader, press Ctrl+Z and reload. The original text returns without its quote, page and PDF ID. With an unchecked model answer seeded in the exact format from `synthesis_matrix.ts:371`, Papers changed from a blocked local-model suggestion to “Verified matrix” and allowed Capture. Saving Evidence kept that kind, with the separate Source checked box still clear. Each input starts a verified manual cell and retains only exact source matches. Undo cannot recover discarded entries (`synthesis_matrix.ts:631–645`, `matrix_authorship.ts:63–91`, `research_papers_core.ts:266–289`). Keep provenance and review state in edit history and require explicit review before unlocking unsupported answers.

2. **Major — The ordinary Reader pop-out loses the PDF.** From Papers, open a three-page browser PDF. Go to page three and use Split → Pop Out Reader. Even with `page=3` in the URL, the window showed metadata, “Page 1/1” and a request to attach the file. No canvas appeared. The pane URL carries no file key. Only the desktop path loads PDF bytes (`main_desktop_actions.ts:54–74`, `split_pane_doc.ts:25–33,169–209`). Use the portal window’s library and file checks, load the browser bytes and validate the requested page against the PDF.

3. **Major — An EPUB highlight sends an invalid native location.** Select “paragraph in part 3” in chapter three and highlight it. The desktop request sent page `6642112131` for `epubcfi(/6/6!/4/2,/1:12,/1:31)`. `qiqqa_reader_interactions.ts:246–270` passes a CFI to `main_actions.ts:404–419`, which concatenates every digit. `../src-tauri/src/cmd_library.rs:208–230` expects a u32. Pass the zero-based spine index separately, as consumed by `crates/folio-app/src/engine_desktop_docs.rs:591–595`.

4. **Major — A checked chapter can open the wrong source.** In Papers, save a checked note for chapter 19 of a three-chapter book. Open its Evidence source. Reader silently shows chapter three. The warning covers PDFs only (`research_dialogs.ts:321–326`, `pdf_file_details.ts:59–67`, `qiqqa_reader.ts:174–184`). Check the loaded spine and keep unresolved chapter numbers as text with a warning.

5. **Major — Erasure leaves a reportable native annotation.** Underline across two pages and erase the first mark. Both inserts reached the desktop bridge. Erase removed the local mark and sent metadata only (`qiqqa_reader_highlights.ts:50–55`, `main_tab_reader.ts:67`, `main_shell_actions.ts:196–257`). Reports read the native rows (`crates/folio-app/src/engine_research.rs:305–318`). Retain the inserted IDs from `main_actions.ts:411–428` and commit the corresponding deletion before confirming erasure.

6. **Major — A private backup drops browser portal pins.** Pin Figure 2, confirm its IndexedDB record and export a unified backup. The JSON contained an empty portals list and neither the pin ID nor caption. The private exporter reuses portable references (`studio_vault.ts:249–267`, `bundle_archive.ts:17–28,135–143`). Include file-scoped pin records in private snapshots and validate them when reconnecting the file.

7. **Major — Copy with Citation drops the second page.** Copy a selection crossing pages one and two. The in-memory clipboard included both passages with only “p. 1”. The clip retained its end page (`qiqqa_reader_interactions.ts:292,366–368`), but the formatter takes just the first (`reader_copy.ts:44–49`, `reader_clip_events.ts:56–70`). Format the range consistently across copy actions.

8. **Minor — A keyboard preview vanishes under the pointer.** Select Figure 2, press Alt+Enter and hover Pin. The button disappears within 550 ms. Stage exit schedules closure after 260 ms, while the keyboard path supplies empty pointer handlers (`reader_portals.ts:194–195,405–413,465–468,534–536`). Cancel closure on pointer entry or keep keyboard previews until dismissal.

**Verification.** 60 of 62 serial production Chrome checks passed in Mateo and Arthur. Both missed-peer checks timed out at `../e2e/browser_primary_sources.spec.ts:408` when Pin detached. Prior Matrix removal, duplicate sources, immediate post-promotion underlines, per-page highlights, invalid printed pages and file-checked portal windows passed. The same Pin check failed again in Mateo. A keyboard-only variant correctly rejected the stale write. The dedicated portal checks the file and resolves its password locally (`portal_window.ts:67–88`). Separate 501-paper catalog and cold EPUB retry checks passed. All 123 targeted Node tests passed, including the added printed-page export check. The findings above include nine additional Chrome probes. The scoped `git diff --check` was clean. I used isolated browser state, local synthetic files, a memory clipboard and simulated desktop commands. I reviewed Rust statically. Some inherited Reader paths, including the floating pane, predate this diff. No rebuild, installed desktop run or full suite.
