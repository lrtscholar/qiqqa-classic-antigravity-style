# Quick Word independent review, round 2

| Category | Score / 10 |
| --- | ---: |
| A Correctness | 7.9 |
| B Parity with exchange promises | 8.6 |
| C Guardrails and security | 9.6 |
| D Data safety and sync | 6.8 |
| E UX and accessibility | 8.7 |
| F Code quality and tests | 9.0 |

**Fail. Five blockers and three major findings.** Passing requires 9.5 in every category and zero blockers. I reviewed `721737c` against `51ef470`, including `f16999a`, `fc853fb`, `8cfa7b4`, `4c0dc52` and `3b3d1ab`. TypeScript paths start at `apps/desktop/src/`. The scope is Quick Word exchange and source integrity. Live Word fields are outside this lane.

1. **Blocker. A second pane can erase a saved draft.** `split_workspace.ts:355–360,398–414`, `main_workspace.ts:98–116`, `office_word_pane.ts:497–503`. In Split Studio, choose PDF + Word, then switch pane one to Word. Edit the first paragraph on the left, then type at the end on the right. The right pane saved stale text over the new paragraph and citation. Replacing the draft from DOCX on the left and typing on the right also erased the import, confirmed on reload. Neither produced a recovery copy. Refresh sibling editors on changes and reject edits against a superseded pane revision before mutating the model.

2. **Blocker. Annotation Report overwrites the manuscript.** `qiqqa_annotation_report.ts:254,431`, `main_workspace.ts:428–448`. I saved a titled draft with a Ye citation, generated the library annotation report and clicked Export to Word. Without confirmation the report replaced the title and all blocks. Reload showed only the report. Export independently or offer a preview with append, cancel and explicit replacement, retaining a recoverable copy.

3. **Blocker. Whitespace silently changes the cited paper.** `writing_ranges.ts:357–377`, `word_citation_plan.ts:63–69,99–108`. Match `[@ye2022stochastic; @ahrens2022smart]`, enclose it in quotes, rename Ye’s key to `Changed2025` and assign the old key to van de Schoot. Removing the opening quote correctly blocked export. Adding one space after `[` cleared the warning, replaced `doc-fsrs` with `doc-asreview` and exported van de Schoot. Preserve each unchanged token’s ID through delimiter edits. Require explicit reassignment on conflicts.

4. **Blocker. One Undo activates literal examples.** `writing_ranges.ts:309–350`, `office_word_pane.ts:184–187`. Import `Example [@ye2022stochastic]` with matching off. Select all, type 81 consecutive x characters and press Ctrl+Z. Chrome restored the text but the original snapshot had expired. DOCX cited Ye and added References. With 80 characters the example remained literal. Group snapshots by undo operation and protect restored markers if history cannot establish ownership.

5. **Blocker. The readers change numeric ranges.** `word_browser.ts:82–89,146–148`, `crates/folio-office/src/docx_import.rs:64–81,188–193`. Separate 10 and 12 with `w:noBreakHyphen` and define a tab stop under `w:pPr/w:tabs`. In both paragraph and table cell, Chrome saved and re-exported an extra leading tab and `1012`. Rust uses the same descendant scan. Read visible run content, preserve the nonbreaking hyphen and ignore tab definitions.

6. **Major. Editing a locator doubles the label.** `writing_ranges.ts:365–377`, `word_citation_plan.ts:99–108`, `word_browser.ts:28–35`. I seeded a saved InCite cluster for Ye, then edited only its visible locator. Changing 7 to 8 exported `Text. [1, page 8] [1]`. Deleting the separator also duplicated the number. Track damaged clusters for review before formatting and offer a locator editor.

7. **Major. Recovery discards the selected style.** `writing_versions.ts:43–44,76–84`, `writing_recovery.ts:145–147,164–168`. With Numeric on, change the main title then disable Numeric in a stale pop-out. Recovery stored false but listed no changes. Review said the edit was saved. Reopening discarded it. Include `numeric` in both comparisons and keep label changes consistent with that style.

8. **Major. Deeper heading styles are undefined.** `word_browser.ts:55`, `word_package.ts:22–27`, `crates/folio-office/src/lib.rs:378–388,469–477`. Re-exporting H4 and H9 produced style references absent from the downloaded styles part. Both encoders define only H1–H3. Define all nine levels with corresponding outline levels and test the style references.

**Native writes.** `apps/desktop/src-tauri/src/cmd_office.rs:71–92` requires IDs for formatted spans. `crates/folio-app/src/engine_word_citations.rs:142–174,189–246,269–305` checks UTF-16 boundaries, marker text and live library IDs before atomic replacement. An incorrect ID already reassigned by the editor can still satisfy those checks.

**Checks and limits.** All 37 focused Node 22 tests passed in the moving worktree. The Word, InCite and writing files tested matched the pin. Serial disposable Chrome checks on port 45759 inspected saved data and DOCX XML. UTF-16 numbering, repeated-marker deletion and redo, keyboard search, chart jumps, multiline cells and stale cross-window import refusal passed. Malformed XML, DTD, duplicate main parts, CRC failures and drawing-only files were rejected. Native validation and atomic writes were reviewed in code only. No OS clipboard tests, Tauri, Word, LibreOffice, build or full suite.
