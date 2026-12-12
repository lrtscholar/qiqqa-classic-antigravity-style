# Quick Word independent review, round 3

| Category | Score / 10 |
| --- | ---: |
| A Correctness | 8.2 |
| B Parity with lane promises | 8.7 |
| C Guardrails and security | 9.6 |
| D Data safety and sync | 7.4 |
| E UX and accessibility | 8.8 |
| F Code quality and tests | 9.2 |

**Fail. Four blockers and four major findings.** Passing requires 9.5 in every category and zero blockers. I compared `fa14f5f` with `51ef470`. TypeScript paths start at `apps/desktop/src/`. K denotes Ye’s `ye2022stochastic`. Live Word fields are outside this review.

1. **Blocker. Revising a paragraph silently switches papers.** `writing_ranges.ts:415–429,494–513`, `word_citation_plan.ts:135–149`. Insert Ye via IEEE InCite with page 7 after “Before.” Wrap the paragraph in quotes, rename Ye’s key and assign K to van de Schoot. Deleting the opening quote correctly raised a warning. Selecting all and inserting `Revised. [1, page 8] [@K] next.` in one edit cleared it. The saved ID switched from `doc-fsrs` to `doc-asreview`. DOCX contained `[1, page 8] [1]` and cited van de Schoot. Preserve surviving marker IDs even when an edit covers the whole generated label. Require review when its boundaries or locator changed.

2. **Blocker. Matching a placeholder defers source identity until reformatting.** `office_word_pane.ts:447–452`, `word_citation_plan.ts:72–77,135–143`, `main_tab_incite_expedition.ts:76–84`. I opened a DOCX containing `Compare {K}` with matching checked. No ID was saved. After the same key reassignment, Reformat Document silently saved and exported van de Schoot. Pin eligible standalone placeholders at matching and verify those IDs before converting them.

3. **Blocker. A line break activates a quoted example.** `writing_ranges.ts:261–265`, `writing_citations.ts:115–137,208–217`, `word_transfer.ts:39–52`, `research_bus_core.ts:286–293`. Enter `Instructions said “Use the abbreviation`, a newline, then `[@K] in the text.” Then cite [@ahrens2022smart].` Both Quick Word and Project Writing → Writer → Quick Word exported Ye inside the quotation and added both references. Renaming Ye also rewrote the Quick Word quotation. Compute quote spans across line breaks before splitting blocks and reuse them in renaming, transfer and rendering.

4. **Blocker. The same clip exports contradictory page numbers.** `clip_stack_core.ts:785–805`, `writing_citations.ts:36–45,188–199`, `word_citation_plan.ts:66–71`, `word_review.ts:60–70,95–105`. A bulleted page-two Ye clip sent directly or through Project Writing and Writer produced `[[1], p. 2]`. Edit citation displayed an empty locator. Entering 8 exported `[[1, page 8], p. 2]` without warning. Consume the full emitted locator using `citationLocator`, carry its source and page into review and replace the whole citation once.

5. **Major. A chart jump edits the wrong occurrence.** `word_sources.ts:146–151,164–171`. Two blocks cited Ye. Clicking bar two selected the second marker, but Edit citation opened block one. Page 12 then appeared only in the first paragraph and its export. Record the exact occurrence for chart jumps and revalidate it before editing.

6. **Major. A quoted prefix makes a citation disappear.** `word_review.ts:68–71,136–151`, `word_citation_plan.ts:58–60,104–114`. Applying prefix `see “Results”` left zero sources and no warning. Formatted DOCX retained the raw marker and omitted References. Distinguish quotation marks inside generated fields from surrounding prose and verify the final formatted span before applying.

7. **Major. Visible paragraphs inside Word content controls disappear.** `word_browser.ts:117–137`, `crates/folio-office/src/docx_import.rs:208–258`. Between Introduction and Conclusion I placed a paragraph reading “The primary endpoint FAILED.” inside `w:sdt/w:sdtContent`. Chrome previewed two blocks. Both the saved draft and re-export omitted the result. Both readers iterate direct body children. Traverse visible block wrappers in order or flag omitted text before replacement.

8. **Major. Reformat Document still rewrites TeX arguments.** `word_citation_plan.ts:33–51`, `word_citations.ts:58–72`. Chrome converted the argument of `\texttt` followed by a newline and `{K}`, and the spaced second argument in `\href{https://example.org} {K}`. Handle whitespace between arguments and across soft breaks while retaining standalone placeholders.

**Verification and limits.** All 32 focused Node 22 tests passed with 59 modules checked against the pin. Serial disposable Chrome on port 45770 passed all 25 eligible Word cases in Mateo and the locator review rerun in Arthur. The eight round-two scenarios passed, including sibling invalidation, filtered report download, long Undo, style recovery, visible runs and deep headings. I ran 13 additional probes and inspected stored drafts and downloaded XML. External traffic was blocked and clipboard access isolated. Native validation and atomic writes at `crates/folio-app/src/engine_word_citations.rs:142–174,189–246,269–305` were inspected only. No OS clipboard, Tauri, Word, LibreOffice, rebuild or full suite.
