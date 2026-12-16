# Project Writing independent review, round 2

| Category | Score / 10 |
| --- | ---: |
| A Correctness | 8.5 |
| B Lane promises | 8.9 |
| C Guardrails and security | 9.7 |
| D Data safety and sync | 7.2 |
| E UX and accessibility | 9.3 |
| F Code quality and tests | 9.2 |

**Fail. Three blockers and three major findings.** Reviewed the integrated source at `2f4a6fe`, including `75c88a0`. Paths start in `apps/desktop/src/`. I reproduced each finding with isolated, in-memory fixtures.

1. **Blocker. Switching libraries can silently change the cited paper in Writer and Word.** `office_state.ts:7,633–649`, `main_research.ts:92–126`, `main_workspace.ts:591–596`, `office_writer.ts:66`, `office_docx.ts:171–174`. I appended a draft citing `[@Old] (p. 7)` from one library. Opening the same stored manuscript against another library with that key changed the resolved document ID. The exported Word bibliography named the second library’s paper. Bind the manuscript to its source library and verify that binding at append, preview and export, or isolate Writer manuscripts by library. Preserve existing manuscripts and require explicit resolution when ownership is unknown. Test two libraries sharing a key.

2. **Blocker. A rename still edits quotations in both destination copies.** `research_bus.ts:184–200`, `research_bus_core.ts:216–223,253–269`, `studio_vault_core.ts:63–66,128–140`. I saved a generated excerpt through both the Writer and Notes handoffs. A verified `Old` to `New` rename from another library produced eight incorrect substitutions across the two global stores. It changed `x@Old`, `\@Old`, inline code and fenced code in each copy while missing the real `[@old]` citation. Exclude these stores from whole-JSON substitution. Rewrite only recognized citations in fields with verified source ownership. Apply the same constraint to `main_shortcuts.ts:27–41`. Test saved destination copies as well as projects.

3. **Blocker. Overlapping saves can lose an acknowledged draft from a different library.** `research_project.ts:182–189,221–233`, `research_studio.ts:58–71`. The conflict check precedes a whole-store replacement. I simulated two windows by completing B’s save immediately before A’s storage write. B successfully read back its new text. Both saves returned success, yet the final store contained A’s edit and B’s previous text. Recovery sees no failure. Serialize the read, validation and commit across all project-store writers, including renames, or preserve independently recoverable revisions. Test interleaved saves and the fallback when locking is unavailable.

4. **Major. Currency in captured evidence hides a real citation.** `research_writing_core.ts:239–252`, `writing_citations.ts:60,90–91`, `office_docx.ts:57–66`. Two generated quotations on one line produced `“Price $10.” [@Old] (p. 1) “Price $20.” [@B] (p. 2)`. The parser treated the intervening text as math. Writing reported no problems and counted only B. Notes linked only B. Word dropped both currency signs and omitted Old from the bibliography. Escape literal dollar signs in captured material and distinguish currency from math in authored prose. Test both forms against Word XML.

5. **Major. Preview and Word number the same citation differently.** `office_writer.ts:66,391–398`, `office_docx.ts:172–184`. With `[@Old]` in the abstract and `[@B]` in the body, IEEE preview displayed B as [1] and omitted Old from its references. Word displayed B as [2]. Generate preview and export from one ordered set covering both fields and test the displayed abstract.

6. **Major. A removed EPUB’s chapter becomes a page.** `research_dialogs.ts:201–204`, `research_writing_core.ts:9–20,62–65,244–252`, `research_writing.ts:201–207`. Evidence saved with `locator: 'chapter'` and position 7 generated “Check source · Book · p. 7” after the book became unavailable. Pass the saved locator to the card, excerpt and plan when the record is missing. Test that all retain “ch. 7”.

**Verification.** I ran 84 passing Node 22.24.0 tests across Writing, handoff, Studio, research bus, Office, local storage, Vault and Vite layers. The original project rename fixture, mixed-case clusters, metadata escaping, exact append and unload guard passed. I traced per-project undo, sample labels and recovery controls in source. The lane author separately reported 30 passing browser checks across three personas. I did not run a build, Playwright, native close events or actual concurrent windows.
