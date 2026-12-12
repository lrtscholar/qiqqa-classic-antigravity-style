# Quick Word independent review, round 4

| Category | Score / 10 |
| --- | ---: |
| A Correctness | 8.6 |
| B Parity with lane promises | 8.9 |
| C Guardrails and security | 9.6 |
| D Data safety and sync | 7.8 |
| E UX and accessibility | 9.2 |
| F Code quality and tests | 9.2 |

**Fail. Three blockers, three major findings and one minor finding.** Passing requires at least 9.5 in every category and zero blockers. I compared `1b1b459` with `51ef470`. TypeScript paths start at `apps/desktop/src/`. K denotes Ye’s `ye2022stochastic`.

1. **Blocker. A multiline quotation loses its previously linked paper during transfer.** `word_transfer.ts:10–24,42–49,73–83`, `office_word_pane.ts:191–194`. In Project Writing, enter `Before. [@K] (p. 7)`, preview, then wrap the sentence in curly quotes with a newline before the marker. Rename Ye to Changed2025 and assign K to van de Schoot. Send to Writer, then Quick Word. Writer retained `doc-fsrs` and page 7. Quick Word saved only literal ranges. Remove the opening quote and replace the second paragraph with `Revised. [@K] (p. 8) next.` The saved ID became `doc-asreview` without warning. DOCX cited van de Schoot on page 8. Carry inactive token IDs and file origins separately from multiline protection and recheck surviving markers after revision. The single-line test skips this assertion for multiple blocks in `../tests/unit/word_integrity.test.ts:62–69`.

2. **Blocker. Ambiguous bracketed markers silently acquire an owner.** `word_citation_plan.ts:169–192,256–265`, `office_word_pane.ts:461`. Give van de Schoot the same K as Ye. Open a DOCX containing `Compare [@K].` with matching checked. Quick Word displayed a warning but saved no ID. Change Ye’s key to Changed2025. The warning disappeared and DOCX cited van de Schoot without review. Save an explicit unresolved identity for every ambiguous marker, including group members, as already done for placeholders. Require confirmation before assigning a paper.

3. **Blocker. Writer’s DOCX matching activates quoted examples.** `office_docx.ts:374–386,403–416`, `office_writer.ts:645–652`. Import two paragraphs beginning `Instructions said “Use the abbreviation` and continuing `[@K] in the text.” Then cite [@ahrens2022smart].` Select all and choose Match selected Word citations. Writer matched two. Both Writer and Quick Word DOCX replaced the example and added Ye to References. The matcher parses each imported range separately. Compute quotation spans across the imported paragraphs before unlocking selected keys.

4. **Major. Inspector edits rewrite unmatched external TeX citations.** `word_import.ts:12–15`, `word_citation_plan.ts:159–164`, `research_bus_core.ts:300–310`. Import `Methods \cite{K,ahrens2022smart}.` and `Appendix [@K]` with matching off. Rename Ye to Changed2025. The saved draft and download changed the first key in the TeX list. The appendix stayed literal. Protect imported command arguments from automatic renames, including comma-separated keys.

5. **Major. Verbatim protection stops at a Word block boundary.** `word_citation_plan.ts:55–79`, `writing_citations.ts:104–110`. Open a matched DOCX with separate paragraphs for `\begin{verbatim}`, `Example {K} and [@K]` and `\end{verbatim}`. Export formatted the bracketed example. Reformat Document also converted the placeholder. Carry verbatim environment state across blocks and reuse it for renames and export.

6. **Major. Inline verbatim delimiters can swallow real citations.** `writing_citations.ts:73–88,122–125,230–246`. In one paragraph, `Read \verb|"| before [@K] and \verb|"|, then [@ahrens2022smart].` exported the first marker raw and omitted Ye. Quotation pairing sees the literal double quotes. Also, `\Verb[showspaces=true]|{K}|, \texttt {K} and {K}.` left the final standalone placeholder unconverted. Recognize optional arguments and mask verbatim bodies before pairing quotes.

7. **Minor. A regression test races the initial save.** `../e2e/word_integrity.spec.ts:75–76,129–130`. The displaced-label test threw reading `blocks[0]` twice in Mateo and once in Arthur. Poll `blocks?.[0]?.text` until storage exists. The guarded version passed in Arthur.

**Verification and limits.** All 46 focused Node 22 tests passed. Serial isolated Chrome at loopback port 45782 passed 36 of 37 eligible Mateo cases. All eight original repair scenarios worked, including three clip routes, chart selection, quoted affixes, wrapped Word content and the original TeX examples. The separate displaced-label check needed the guarded poll. Additional probes inspected stored identities and downloaded XML, denied a writing lock and recovered after reload, checked a repeated occurrence within one block and verified Escape focus return and accessibility audits in both layouts. I inspected native import and rendering without executing them. The harness blocked external traffic and isolated clipboard APIs. I skipped the OS clipboard case, rebuilds, native applications and full suites.
