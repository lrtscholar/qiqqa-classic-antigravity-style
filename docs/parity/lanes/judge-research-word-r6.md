# Quick Word independent review, round 6

| Category | Score / 10 |
| --- | ---: |
| A Correctness | 9.0 |
| B Parity with lane promises | 9.2 |
| C Guardrails and security | 9.7 |
| D Data safety and sync | 8.6 |
| E UX and accessibility | 9.3 |
| F Code quality and tests | 9.4 |

**Fail. One blocker and two major findings.** I reviewed `c4c8fd6` against `51ef470`. Passing requires at least 9.5 in each category and zero blockers. Paths below start at `apps/desktop/src/`. K means `ye2022stochastic` and A means `ahrens2022smart`.

1. **Blocker. Reordering two sentences can silently change the cited paper.** `writing_ranges.ts:469–488,644–664,789–803`, `word_citation_plan.ts:131–158,181–196`, `office_word_pane.ts:494–504,534–543`. Give van de Schoot the same key as Ye. Import `The manual says “Use [@K].” Compare the findings [@K].` with matching enabled. Rename Ye to `Changed2025`. Quick Word shows one citation to check. Select the paragraph and replace it with `Compare the findings [@K]. The manual says “Use [@K].”` Undo, redo and export with numbering. The unresolved owner now belongs to the quoted example. The live occurrence has `doc-asreview`. The downloaded file says “Compare the findings [1].” and lists van de Schoot without approval. A separate Node check reproduced the switch with a known Ye ID and with the shared Writer and Project bindings. Recovery pairs all spellings in order whenever their counts agree. Match moved passages using their surrounding text and active or literal status. When identity remains uncertain, require review of the live occurrences. Cover both saved and unresolved owners.

2. **Major. A later possessive can swallow a real citation.** `writing_ranges.ts:286–295,307–320`, `writing_citations.ts:310–314,334–340`. Import `The term ‘Results’ in [@K] reflects the reviewers’ concerns. Then see [@A].` with matching enabled. Quick Word leaves K raw and numbers A first. In Writer, select the entire imported text and match. Only A matches. The apostrophe after “reviewers” replaces the possible closing mark after “Results”. The intervening citation disappears before the author can check it. Retain competing boundaries and offer review for markers whose status depends on the choice. Test repeated possessives as well as ordinary quoted headings.

3. **Major. An inch mark can expose a quoted example.** `writing_ranges.ts:307–315`, `office_docx.ts:397–416`, `word_citation_plan.ts:56–77,93–101`. Repeat the same import with `The editor wrote "Use a 12" display [@K] in the study." Then cite [@A].` Both exports replace the quoted K with a number. Writer matched both keys without prompting. The digit check prevents an inch mark from opening a quotation, but an existing quotation closes immediately after 12. Treat a possible measurement inside a quotation as a provisional boundary when a later closing mark exists. Protect or confirm the affected marker and preserve the existing chapter-number test.

**Round-five retest.** The original three reproductions passed. A revised bare key before a colon retains its saved or unresolved ID through undo and redo. Exact keys ending in a colon retain it. Multiline possessives with a clear closing mark stay literal, and Writer asks about the original uncertain passage. Both measurements in the unquoted example reach References. See `writing_ranges.ts:423–456`, `office_writer.ts:647–650` and `../tests/unit/word_integrity.test.ts:101–173,280–356`.

**Verification.** All 49 tests in `word_integrity.test.ts` and `word_roundtrip.test.ts` passed serially under Node 22 with sources checked against the pinned Git objects. Additional in-memory checks examined identities, match decisions and DOCX XML. A disposable, muted 1280 × 800 Chrome session reproduced all three findings on the loopback production snapshot at port 45799. I checked saved draft data and downloaded Quick Word and Writer XML using synthetic records, blocked external requests and a mocked clipboard. I did not build, run full suites or exercise native apps or the OS clipboard.
