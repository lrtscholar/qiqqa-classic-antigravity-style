# Project Writing independent review, round 3

| Category | Score / 10 |
| --- | ---: |
| A Correctness | 8.6 |
| B Lane promises | 9.0 |
| C Guardrails and security | 9.5 |
| D Data safety and sync | 7.5 |
| E UX and accessibility | 9.2 |
| F Code quality and tests | 9.2 |

**Fail. Four blockers and one major finding.** I compared `faa28ea` with `origin/release/v2.0` at `58e3b46`. Paths below start in `apps/desktop/src/`. I reproduced all five findings in disposable Chrome tabs with test data.

1. **Blocker. Editing Matrix in another library erases a saved cell.** `synthesis_matrix.ts:75,115–116,250–265,585–595`. I opened Matrix in two tabs using the repository’s desktop bridge fixture with different library UUIDs and different paper IDs. After both mounted, I entered “Alpha personal [@Old]” in A and verified its text and library ID in storage. Editing B’s first cell 250 ms later put A’s cell back to its empty, automatically extracted value. Each tab writes its entire original matrix to the same native storage key. Scope native matrices by library and preserve existing authored material. Serialize changes, merging each changed cell with fresh state and flagging conflicts.

2. **Blocker. A linked draft can open another library’s paper.** `research_writing_core.ts:220–227`, `knowledge_legacy_bridge.ts:208–216`, `research_bus_core.ts:191–203`, `main.ts:234–241`. I gave two browser libraries different papers with ID `samedoc` and key `Old`. I saved `[@Old] (p. 7)` from Alpha to Notes. In Beta’s vault, clicking p. 7 opened “Unrelated book Beta” without a warning. The note records Alpha’s library ID, but the URL contains only the document and page. Carry the owning library in the link and parser. Check it before navigating and use the stored note owner for older links.

3. **Blocker. Two successful Notes handoffs can leave only one note.** `main_research.ts:63–75`, `knowledge_legacy_bridge.ts:208–222`, `knowledge_state.ts:11–13,74–90`. In default and named library tabs, I saved different drafts locally and triggered Save to Notes simultaneously. Both tabs reported success. A fresh tab found only Alpha’s note. Cache invalidation arrives too late to prevent whole-vault replacement. Serialize the handoff and competing updates, including renames. Read current vault data under the lock and acknowledge only a committed insertion.

4. **Blocker. Simultaneous Writer appends lose an acknowledged copy.** `main_research.ts:131–148`, `office_clip_target.ts:16–22`, `office_state.ts:684–698`. Two tabs in one library had different saved projects, Alpha and Beta. I opened both append dialogs on the same manuscript ending and confirmed both together. Both reported success. The stored manuscript contained only the previous text and Beta. Both project drafts survived. Serialize the destination check and write per Office file. Require renewed confirmation if the ending changed while waiting.

5. **Major. Captured prices still hide a source link in Notes.** `research_writing_core.ts:242–255`, `knowledge_markdown.ts:66–75`. I inserted two direct quotations on one line, “Price $10.” and “Price $20.”, with pages 1 and 2. Writing preview showed both citations and the note stored both links. Notes rendered the text between escaped dollar signs as a KaTeX error, leaving only p. 2 clickable. Protect escaped currency before parsing math. Assert both clickable anchors in the rendered note.

**Verification.** All 118 focused Node 22.24.0 tests passed, including Word XML, abstract numbering, EPUB chapter fallback, legacy Office choices and backup round trips. Forty pairs of simultaneous project saves preserved both libraries, including twenty pairs without Web Locks. A stale same-project edit triggered unload protection and recovered as a separate project. Denying IndexedDB access preserved pending text through navigation and Retry. A real inspector key change updated the project, Writer, Quick Word, Notes and a manual Matrix cell while preserving foreign manuscripts, escapes, addresses, code and quotation blocks. The Writing controls passed a 550-pixel width check. I used the supplied review build and simulated the desktop bridge for Matrix. I did not run native Tauri or a build.
