# Project Writing independent review, round 5

| Category | Score / 10 |
| --- | ---: |
| A Correctness | 8.4 |
| B Lane promises | 9.0 |
| C Guardrails and security | 9.5 |
| D Data safety and sync | 7.4 |
| E UX and accessibility | 8.9 |
| F Code quality and tests | 9.2 |

**Fail. Five blockers and two major findings.** I compared `bbf4be1` with `58e3b46`, including `ea44c01` and the merged Notes handlers. The five original round 4 reproductions passed. The findings below include existing behavior in linked actions that can still change saved work. Paths start in `apps/desktop/src/`.

1. **Blocker. Changing reading stage erases saved personal notes.** `knowledge_actions.ts:102–110,132–146`, `research_bus.ts:70,295–325`. I shortened the editable heading to “## Personal Synthesis”, appended my conclusion and verified it in storage. Changing only the paper’s stage from Read to Top priority replaced that conclusion with starter text. Selecting the same paper in the literature picker did likewise. Refresh retains only the suffix after an exact heading. Track the last generated content separately, update only unchanged generated sections and preserve the whole note for review when boundaries are uncertain.

2. **Blocker. Load Scaffold replaces the entire manuscript.** `office_writer.ts:97,170–179`. The tooltip promises to insert section headings. One click overwrote both the saved manuscript and its comparison copy with example prose. Track Changes was on, but it recorded no reversible replacement. Insert headings without replacing current work. Require review and keep a recoverable version for any explicit replacement.

3. **Blocker. Reformat Document deletes research data in Quick Word.** `main_tab_incite_expedition.ts:64–104`. After Copy to Word editor, InCite changed “a benefit (n = 45) [@ye2022stochastic]” to “a benefit (Ye, 2022) [@ye2022stochastic]”. It replaced “(n = 32)” inside a quotation block too. The expression treats any adjacent parenthetical as a generated citation. Store and verify generated ranges, skip quotations and literal examples, and preserve unfamiliar text.

4. **Blocker. A key rename rewrites a captured quotation.** `clip_stack_core.ts:774–777`, `main_clip_stack.ts:346–365,477–498`, `research_bus_core.ts:236–243,262–268,300–309`. I sent a Reader clip from `doc-asreview` to Writer and Quick Word using Bulleted with inline citations. Renaming a different paper through the inspector changed the quotation “Our input used [@ye2022stochastic] as a literal token.” to include `[@Changed2025]` in both files. Preserve captured ranges through formatting and transfer. Rename only authored or generated references outside those ranges.

5. **Blocker. A multi-paper note opens a foreign paper.** `main_clip_stack.ts:460–466`, `knowledge_clip_targets.ts:83–95`, `note_sources.ts:14–16,38–49`, `knowledge_obsidian_wiring.ts:235–242`. I sent two default-library clips together to Obsidian and imported “Unrelated excavation study” under `ye2022stochastic` in a new library. The original collection had no owner. Preview and Outgoing Links resolved to the new record, and PDF opened it. Persist library and document IDs per captured source. Disable ambiguous or unassigned collection links pending explicit resolution.

6. **Major. Copy to Word editor drops headings.** `office_writer.ts:361–378`, `main_workspace.ts:659–673`. A manuscript with consecutive Analysis and Method headings, prose and a final Conclusions heading arrived with Method alone. Emit headings as independent blocks in source order, including empty sections, and preserve heading depth.

7. **Major. Quick Word text fields lack accessible names.** `office_word_pane.ts:472–530`. After adding a quote and a table, all 19 block textboxes matched an empty accessible name in Chrome. Label each field by block type and position, including row and column for cells.

**Verification.** All 143 focused Node 22.24.0 tests passed. I used disposable Chrome contexts on the supplied production preview at port 45703. Reader clip inputs followed the repository’s event fixture. I verified rejection after key expansion, two simultaneous literature-note saves with one tab lacking Web Locks, a blocked picker write and retry, suppression of a foreign owned note’s links, stale Writer and Quick Word recovery through reload and renewed review, and an actual Reader selection appended to a typed Matrix cell before rename. I also verified single-key repair, plan undo across navigation, exact Writer append and two priced passages with working Notes links. I did not build, use native Tauri or run the full browser or persona suites.
