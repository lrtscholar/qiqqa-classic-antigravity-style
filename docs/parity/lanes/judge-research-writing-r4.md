# Project Writing independent review, round 4

| Category | Score / 10 |
| --- | ---: |
| A Correctness | 8.7 |
| B Lane promises | 9.0 |
| C Guardrails and security | 9.5 |
| D Data safety and sync | 7.8 |
| E UX and accessibility | 9.2 |
| F Code quality and tests | 9.3 |

**Fail. Three blockers and two major findings.** I compared `f0f2859` with `58e3b46` and reproduced all five findings in disposable Chrome contexts against the supplied production preview on port 45696. File paths start in `apps/desktop/src/`.

1. **Blocker. Rejecting an insertion after a key change deletes original prose.** `research_bus_core.ts:296–300`, `office_writer.ts:773–777`, `office_writer_track.ts:161–172`. Start with “Keep EVIDENCE here. [@Old] ends ” in Writer, enable Track Changes and type EVIDENCE at the end. Rename Old to Expanded2025 through the library inspector. The stored insertion offset remained 32 despite the longer key. Rejecting it saved “Keep  here. [@Expanded2025] ends EVIDENCE”. Writer fell back to the first matching word. Recalculate live offsets and context from each citation edit, including insertions that contain the key. Refuse an ambiguous rejection and leave it pending.

2. **Blocker. Two confirmed literature notes can leave only one saved.** `knowledge_actions.ts:43–48,125–127,152–156`, `knowledge_state.ts:100–119`, `knowledge_obsidian_wiring.ts:116–123`. After saving a project draft to Notes, I opened Notes in two tabs and selected different papers simultaneously in “Make literature note from paper”. Both tabs reported “Synced Literature Note” and read back their own note. A fresh tab found the original draft and only the second paper’s note. I also reproduced the loss in an empty vault. These writes bypass the shared transaction and ignore the save result. Move creation and refresh inside `withKnowledgeWrite`, read fresh state there and await a successful commit before updating the view or announcing success, including in Reader and Research Sync.

3. **Blocker. The Notes sidebar opens a different library’s paper.** `knowledge_obsidian.ts:306–312`, `knowledge_obsidian_wiring.ts:247–254`. In a new library I imported “Unrelated forensic study” under `ye2022stochastic` and created its literature note. Back in the default library the preview correctly suppressed the citation link. The same note’s Outgoing Links PDF button opened the sample spaced-repetition paper `doc-fsrs`. Apply the preview’s ownership check to the sidebar, carry the source identity through the click and verify the current library and document before opening.

4. **Major. Stale Writer and Quick Word edits have no recovery after leaving.** `office_state.ts:651–652,710–712,737–740`, `office_word_state.ts:62–67`, `writing_store_lock.ts:38–44`. Open each file in two tabs, save in A, then type in B. Both editors warned B to copy its work and correctly preserved A. Both allowed unload immediately. Opening Project draft and returning to Writer lost B’s text. Reloading Quick Word lost B’s title. Retain failed versions by file, protect against unload and provide copy, retry against a reviewed version, and discard controls.

5. **Major. A Reader excerpt disables renaming in the rest of a Matrix cell.** `qiqqa_reader_highlights.ts:79–81`, `matrix_store.ts:320–326`, `research_bus_core.ts:340–345`. I typed “Methods match [@Old].” into Methodology for `doc-xycut`, then sent a Reader selection to the same cell. Appending the excerpt dropped `citationLibraryId`. Renaming the referenced paper to Changed2025 left the authored citation at `[@Old]`. Track the ownership and boundaries of authored text separately from captured passages, updating only authored citations.

**Verification.** All 139 focused Node 22.24.0 unit tests and 23 selected browser cases passed. These covered Word XML, citation numbering, legacy files, undo, sample labels, EPUB chapters, Matrix isolation and conflict review, source links, prices, simultaneous project and Notes saves, Writer confirmation and quota recovery. A live inspector rename updated ordinary citations in all five stores while preserving escapes, addresses, code and quotation blocks. I used the desktop bridge fixture for native Matrix behavior. I did not build, run native Tauri or run the full persona suite.
