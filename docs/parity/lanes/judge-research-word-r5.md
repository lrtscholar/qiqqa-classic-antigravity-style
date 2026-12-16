# Quick Word independent review, round 5

| Category | Score / 10 |
| --- | ---: |
| A Correctness | 9.0 |
| B Parity with lane promises | 9.2 |
| C Guardrails and security | 9.7 |
| D Data safety and sync | 8.6 |
| E UX and accessibility | 9.3 |
| F Code quality and tests | 9.4 |

**Fail. One blocker and two major findings.** Passing requires 9.5 in each category and zero blockers. I reviewed `3c4f1cb` against `51ef470`, focusing on Quick Word and the shared writing paths. Source paths start at `apps/desktop/src/`. K stands for `ye2022stochastic`.

1. **Blocker. Revising a sentence to put a colon after a bare key silently changes the paper.** `writing_ranges.ts:394–397,418–438,658–675,738–751`, `writing_citations.ts:394–396`, `word_citation_plan.ts:183–197`. Give van de Schoot the same key as Ye. Import `Compare [@K].` with matching enabled, then rename Ye. Quick Word saves an empty owner and shows one warning. Select the paragraph and replace it with `See @K: a replication study.` The warning vanishes. Storage now has `doc-asreview`. The downloaded DOCX cites van de Schoot and lists that paper without confirmation. A separate Node probe also switched a known `doc-fsrs` pin to `doc-asreview` after temporarily quoting the sentence and reassigning K, in both Quick Word and the shared Writer/Project edit path. Recovery includes the colon in the key while rendering drops it. Use the same bare-token boundaries in recovery, fallback matching and rendering. Preserve internal colons and exact bracketed keys. Test both saved and unresolved owners through revision, undo and export.

2. **Major. A plural possessive ends a quoted example early.** `writing_ranges.ts:275–290`, `writing_citations.ts:295–310`, `office_docx.ts:390–413`. Import two Word paragraphs into Writer, first `The editors wrote ‘The reviewers’ instructions say` and then `[@K] is an example.’ Then cite [@ahrens2022smart].` Select all and match. Writer reported two matches. Its DOCX replaced the quoted marker with [1] and added Ye to References. The apostrophe after “reviewers” closes the quotation. Account for possessives when a later closing mark is present. Where the boundary remains ambiguous, let the author verify the proposed match before changing quoted evidence.

3. **Major. Measurements can hide real citations.** `writing_ranges.ts:275–290`, `word_citation_plan.ts:56–78,91–103`. Import `Participants used 12" displays [@K] and 24" displays [@ahrens2022smart].` with matching enabled. The Quick Word DOCX left K raw and listed only Ahrens. The two inch marks became a paired quotation. Exclude measurement suffixes from opening quotes and test that ordinary quoted passages ending in a number still work.

**Round-four retest.** All seven original reproductions passed. The multiline transfer retained Ye and restored page 8 after review. Ambiguous imports and groups required confirmation, with adjacent page prose intact. Writer matched only the real source outside the original quotation. Unmatched TeX lists survived Inspector edits. Multiblock verbatim and inline examples survived export while neighboring citations remained active. The displaced-label test passed with guarded storage polling. Relevant changes are in `word_transfer.ts:12–77`, `word_citation_plan.ts:165–197`, `office_docx.ts:390–413`, `research_bus_core.ts:293–311`, `writing_citations.ts:92–177` and `../e2e/word_integrity.spec.ts:12,102,155`.

**Verification.** All 26 focused Node 22 tests and eight targeted Mateo Chrome cases passed. Two additional Arthur probes inspected saved identities, match counts and downloaded XML, reproducing the findings above. Chrome used one worker, disposable data, a mocked clipboard and the offline production snapshot on port 45790. I did not build or run native applications, exercise the OS clipboard or run full suites.
