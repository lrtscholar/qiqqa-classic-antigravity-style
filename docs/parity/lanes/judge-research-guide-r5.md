# Project Guide handoffs · Independent review, round 5

| Category | Score / 10 |
| --- | ---: |
| A Correctness | 9.3 |
| B Workflow parity and guidance | 9.6 |
| C Guardrails and security | 9.8 |
| D Data safety and sync | 9.2 |
| E UX and accessibility | 9.4 |
| F Code quality and tests | 9.5 |

**Hold.** Zero blockers, two majors, zero minors. Both round 4 reproductions are addressed. Two related paths through the same Practice panel still leave the learner with a lost answer or a stale study card. I reviewed `01d89b1` and its ledger `a5885c4` as integrated at `5a130df` against `b6aeebf`. The Guide ledger defines parity because the Zotero matrix has no Guide row. Source paths start in `apps/desktop/src/`.

## Findings

1. **Major. A correction made before the rating click hides the only copy of the answer.** `research_practice.ts:76–93,114–135`, `research_shared.ts:33–37`, `research_studio.ts:302–311,478`. Enter an answer, reveal the passage, let a peer finish correcting its text, then select Recalled. The preflight refreshes immediately. The new entry comparison suppresses the earlier attempt in the replacement form. I observed one refresh, zero writes, an empty answer and no review. The earlier answer is still in a private map with no way to copy it. This bypasses the helpful warning shown when the correction instead wins while the rating waits. Use a freshness check without automatic navigation for the revealed answer. On either stale path, retain the text, indicate it was not saved, then offer the existing explicit review action. Test the correction completing before the click, with the answer copyable until review and the corrected passage blank afterward.

2. **Major. A correction can arrive between Make flashcard and insertion.** `research_practice.ts:81,120–122`, `main_research.ts:88–96`, `knowledge_productivity_suites.ts:105–108`, `knowledge_legacy_bridge.ts:188–199`. Practice sends four arguments and omits the verifier. I delayed delivery of the resulting card arguments, saved a correction, then used the Knowledge writer. The original passage was inserted once. A second attempt for the corrected passage inserted zero cards because the same evidence ID was already present. The deck still contained the original text. Pass the frozen source and displayed evidence verification through `onCard` into the Knowledge lock, following `research_evidence.ts:148–159` with non-navigating conflict handling. Preserve existing card history. Test a queued correction, unchanged deck, and successful retry with only the corrected passage.

## Verification and limits

- `research_brief.ts:250–264,341–351,417–455` guards the preview generation and project through the receiving lock. `main_research.ts:69–82,269`, `knowledge_productivity_suites.ts:100–102` and `knowledge_state.ts:110–128` retain that guard at insertion.
- `research_project.ts:335–378,390–402` verifies the rated passage, rejects a rival revision and clears only the corrected entry's rating. `research_practice.ts:128–136` preserves a rejected answer when the writer was already queued.
- I ran 38 targeted Node 22 tests in the Studio, Brief and Guide unit files. All passed. I inspected the parent's production log for `e2e/research_guide_handoffs.spec.ts`. All 20 cases passed under each of Mateo and Arthur, including both write orders and both preview invalidations at lines 208 and 257. Clipboard failures elsewhere in that run are outside this review.
- My extra Node probes used the actual Practice handlers, project persistence and Knowledge card writer, a minimal event host, a delayed callback and an in-memory store. I did not launch a browser, emulate a native WebView, run the full suite or test a screen reader.
