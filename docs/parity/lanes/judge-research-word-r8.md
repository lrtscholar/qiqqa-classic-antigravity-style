# Quick Word independent review, round 8

| Category | Score / 10 |
| --- | ---: |
| A Correctness | 9.1 |
| B Parity with lane promises | 9.3 |
| C Guardrails and security | 9.7 |
| D Data safety and sync | 8.9 |
| E UX and accessibility | 9.4 |
| F Code quality and tests | 9.4 |

**Fail. One blocker and one major finding.** I reviewed `fcdc48f` against `51ef470`. Passing requires at least 9.5 in every category and zero blockers. Paths below start at `apps/desktop/src/`.

1. **Blocker. Adding another occurrence during revision silently removes a verified citation and the bibliography.** In Quick Word, import `Use [@ye2022stochastic] as an example.` with matching off. Enable numbering. At the end of the paragraph insert ` Compare [@ye2022stochastic] for details.` The saved draft links the second occurrence to `doc-fsrs`. The downloaded DOCX says “Compare [1] for details.” and lists Ye.

   Press Ctrl+A in that paragraph. Replace the selection in one operation with the following text.

   `Compare [@ye2022stochastic] for details. Use [@ye2022stochastic] as an example. See [@ye2022stochastic] again.`

   Both original sentences are intact. The saved block now has three literal tokens at offsets 9, 46 and 85 and an empty `formatted` array. Export succeeds without warning. The XML contains three raw markers and no References. Undo restores the original link and bibliography. Redo loses both again.

   `writing_ranges.ts:419–438` skips matching surrounding prose when the occurrence count changes. Lines 493–495 and 543–555 protect every copy as literal. Lines 800–813 then skip review for all three. `word_browser.ts:22–40` exports the empty plan. Match unique unchanged passages even when counts differ. Keep the original example literal and preserve the original live source. Require review if a live occurrence cannot be distinguished from a literal. Test adding and removing occurrences through undo, redo and export.

2. **Major. Typing a quoted example bypasses the new import warning.** In a blank numbered Quick Word paragraph, enter the following text up to and including the digit 2. Pause, then enter the rest, starting with the closing double quote.

   `The instructions read "Use a 12" display [@ye2022stochastic, p. 4] in Trial 2" and cite [@ahrens2022smart].`

   The saved block links the quoted marker to `doc-fsrs`. No review appears. Downloaded XML reads “display [1, page 4] in Trial 2” and “and cite [2].” Both titles appear in References. Importing the complete sentence with matching enabled correctly blocks export for review. A separate character-by-character Node check reproduced the typing failure.

   `office_word_pane.ts:191–194,534–543` pins citations on every input. With one inch mark, `writing_markers.ts:113–116` permits a normal close. When the second possible close arrives, `word_citation_plan.ts:161–163,188–195` treats an automatic binding as sufficient approval. Distinguish explicit review from automatic matching. Recheck provisional bindings when the quote boundary changes. Test incremental typing, keeping the example literal and explicitly approving a citation.

**Round-seven retest and limits.** Both original fixes worked in all five targeted production cases. Reviewed and unmatched examples survived sentence swaps, undo, redo and export. Writer could explicitly match moved examples. Both editors requested confirmation across a locator and a sentence break. Declining left only Ahrens cited. All 60 unit tests in `word_integrity.test.ts` and `word_roundtrip.test.ts` passed serially under Node 22.24.0. I inspected saved drafts and downloaded XML in seven disposable, muted 1280 × 800 Chrome contexts on loopback port 45826 with synthetic data, mocked clipboard access and external requests blocked. No builds, full suites, OS clipboard or native applications were involved.
