# Quick Word independent review, round 7

| Category | Score / 10 |
| --- | ---: |
| A Correctness | 9.1 |
| B Parity with lane promises | 9.3 |
| C Guardrails and security | 9.7 |
| D Data safety and sync | 8.7 |
| E UX and accessibility | 9.4 |
| F Code quality and tests | 9.4 |

**Fail. One blocker and one major finding.** I reviewed `df2f6c8` against `51ef470`. Passing requires 9.5 or higher in every category and zero blockers. Paths below start at `apps/desktop/src/`.

1. **Blocker. Reordering sentences reverses an explicit decision to keep a marker literal.** `word_review.ts:61–75`, `writing_ranges.ts:96–107,215–241,698–713`, `office_word_pane.ts:191–194,534–543`, `word_citation_plan.ts:181–205`. Give van de Schoot the same key as Ye, `ye2022stochastic`. Import this single paragraph with matching on.

   `Use [@ye2022stochastic] as an example. Compare [@ahrens2022smart] for details.`

   Rename Ye to `Changed2025`. Reopen Quick Word, enable numbering, select **1 to check → Review → Keep as literal text** and export. This passes. The saved literal is at offset 4 and only Ahrens appears in References. Now select the entire paragraph with Ctrl+A and replace it in one operation with the same sentences reversed.

   `Compare [@ahrens2022smart] for details. Use [@ye2022stochastic] as an example.`

   Undo restores the literal. Redo loses it again. The saved block binds the example at offset 44 to `doc-asreview`. The downloaded XML reads “Compare [1] for details. Use [2] as an example.” and lists van de Schoot without approval. A separate Node check with **matching off** at import and no review also turned both literals into citations after this swap. A bulk replacement drops covered captures, then the editor automatically matches the exposed markers. Preserve intact, uniquely relocated literal markers through a sentence move. Keep ambiguous surviving examples literal or require review. Test both paths through undo, redo and export while still clearing fully replaced source prose.

2. **Major. An inch mark and a quotation ending in a number expose a quoted page citation.** `writing_ranges.ts:286–304,318–325,335`, `word_citation_plan.ts:69–81,161–165`, `office_docx.ts:401–424`. With the original sample keys, import the following paragraph with matching enabled and export with numbering. In Writer, import the same DOCX, select all, choose **Match selected Word citations** and export.

   `The instructions read "Use a 12" display [@ye2022stochastic, p. 4] in Trial 2" and cite [@ahrens2022smart].`

   Both downloads cite Ye without confirmation. Quick Word renders `[1, page 4]`, Writer renders `[1, p. 4]` and both number Ahrens second. Both double quotes after digits are provisional. The period in `p. 4` ends the search for competing boundaries before the second candidate. Node also reproduced this with `They wrote "Use a 12" display. Follow the example [@ye2022stochastic] in Trial 2" and cited [@ahrens2022smart].` Check all plausible closing marks before discarding uncertainty, including across sentences and locators. Protect the example or request confirmation in both editors. Keep a lone chapter-number ending valid.

**Round-six retest.** All three original production cases passed. With the same collision and rename as finding 1, swapping `The manual says “Use [@ye2022stochastic].”` and `Compare the findings [@ye2022stochastic].` preserved the warning through undo and redo. Export stayed blocked until **Use current key owner**. For `The term ‘Results’ in [@ye2022stochastic] reflects the reviewers’ concerns. Then see [@ahrens2022smart].` the same choice allowed correct numbering after review. With `The editor wrote "Use a 12" display [@ye2022stochastic] in the study." Then cite [@ahrens2022smart].` both exports left the quoted example literal and cited only Ahrens.

**Verification.** All 55 tests in `word_integrity.test.ts` and `word_roundtrip.test.ts` passed serially under Node 22, with changed imports loaded from the pinned Git objects. I ran the three targeted browser cases and both independent reproductions in disposable, muted 1280 × 800 Chrome contexts on the loopback production snapshot at port 45813. I checked saved blocks and downloaded DOCX XML using synthetic data, a mocked clipboard and blocked external requests. I did not build, run full suites, use the OS clipboard or test native apps.
