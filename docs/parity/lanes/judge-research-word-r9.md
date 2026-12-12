# Quick Word independent review, round 9

| Category | Score / 10 |
| --- | ---: |
| A Correctness | 9.0 |
| B Parity with lane promises | 9.3 |
| C Guardrails and security | 9.7 |
| D Data safety and sync | 8.9 |
| E UX and accessibility | 9.3 |
| F Code quality and tests | 9.4 |

**Fail. One blocker, one major and one minor finding.** I reviewed `dc429e6` against `51ef470`. Passing requires 9.5 in each category and zero blockers. Paths start at `apps/desktop/src/`.

1. **Blocker. Formatted DOCX silently assigns the same number to two different papers.** Import `Example. See [@ye2022stochastic] (p. 4).` with matching off. Enable numbering. In that paragraph press Ctrl+End and insert ` Evidence. See [@ye2022stochastic] (p. 4). Compare [@ahrens2022smart].`

   The saved draft binds the second Ye occurrence to `doc-fsrs`. References correctly previews Ye as [1] and Ahrens as [2]. Export succeeds without warning. The downloaded XML reads `Evidence. See [1, page 4] [@ye2022stochastic]. Compare [1].` Only Ahrens appears in References. With the inside locator `[@ye2022stochastic, p. 4]` and no Ahrens sentence, the bibliography disappears entirely.

   `office_word_pane.ts:494–504` replans after converting locators on an export copy. `word_citations.ts:90–96` removes the known live pin before applying the replacement. With identical local prose, `writing_ranges.ts:406–445,456–480,574–585` expands that exact edit to the neighboring example and protects both tokens as literal. `word_citation_plan.ts:146–155` skips the overlapping generated citation. `word_browser.ts:22–40` numbers the remaining source afresh. Keep known formatting edits strictly within their specified ranges. Verify that source IDs, order and occurrence counts survive conversion before writing. Test both locator forms against the preview and actual DOCX.

2. **Major. Reviewing duplicates fails if the author keeps the first locator literal.** Import `Use [@ye2022stochastic, p. 4] as an example.` without matching. Append ` Compare [@ye2022stochastic, p. 4] for details.` Select the paragraph and replace it in one input with `Example. See [@ye2022stochastic, p. 4]. Evidence. See [@ye2022stochastic, p. 4].`

   Open **2 to check** and keep the first literal. On the remaining marker choose **Use current key owner**. The dialog stays open with “Check the source and surrounding text, or keep this passage literal.” The saved owner remains empty and formatted export remains blocked. `word_review.ts:61–75,84–108,229–232` removes the active pin before replacing the locator. The same range expansion captures the explicitly approved token, so validation fails. Apply review to exactly the selected occurrence and shift unaffected ranges by the length difference. Test both decision orders with locators.

3. **Minor. Duplicate review actions are indistinguishable.** In finding 2, `word_sources.ts:112–114` gives both review buttons the same accessible name. `word_review.ts:136–150` shows only the identical marker in each dialog because neither is a possible quotation. Include the occurrence number in the button name and show surrounding prose with the selected marker highlighted.

**Retests and limits.** All three targeted round-eight browser cases passed. Adding and removing a third occurrence survived undo, redo and download. Late closing quotes blocked automatic matching and both explicit choices exported correctly. All 64 tests in `word_integrity.test.ts` and `word_roundtrip.test.ts` passed serially under Node 22.24.0. An additional 8,232 in-memory reorderings of distinct sentences preserved live and literal roles. Six disposable muted Chrome contexts used the production bundle on loopback port 45836, synthetic data, mocked clipboard access and blocked external requests. I checked saved drafts, preview text and downloaded XML. No builds, full suites, OS clipboard, Tauri or external word processors were used.
