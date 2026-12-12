# Quick Word independent review, round 10

| Category | Score / 10 |
| --- | ---: |
| A Correctness | 9.8 |
| B Parity with lane promises | 9.7 |
| C Guardrails and security | 9.7 |
| D Data safety and sync | 9.8 |
| E UX and accessibility | 9.5 |
| F Code quality and tests | 9.7 |

**Pass for the documented Quick Word scope.** Zero blockers, zero major findings and one minor finding. I reviewed `f2376be` against `51ef470`. Product code matches the production build at `a536631`. Frontend paths start in `apps/desktop/src/`.

1. **Minor. Identical hand-edited labels still have indistinguishable review controls.** Type two uses of `[@ye2022stochastic, p. 4]` in different sentences of one paragraph. Enable numbering. Visit each occurrence with **Go to**, then choose **Edit citation** and **Apply citation**. Manually change the 4 to 5 in each generated label. Open **2 to check**. An in-memory reproduction returned two damaged sites with distinct offsets and an empty occurrence string for each. The UI code gives both buttons the same accessible name and shows only the identical label and marker in each blockquote. I verified this variant in the model and code. Free memory stayed below the 3 GiB threshold for a second Chrome run.

   `word_citation_plan.ts:37–65` masks the entire damaged span before counting occurrences. The saved keys remain available at lines 141–145. `word_sources.ts:112–118` omits the ordinal when the count is empty, and `word_review.ts:131–146` then omits the surrounding sentence. Count damaged spans by saved key and position alongside visible occurrences. Keep the parser’s protective masking. Show context for damaged labels and test both decisions. The adjacent jump buttons still select the correct passages and formatting waits for review.

## Round 9 retests

- **Export integrity.** With matching off, import `Example. See [@ye2022stochastic] (p. 4).` Append ` Evidence. See [@ye2022stochastic] (p. 4). Compare [@ahrens2022smart].` Numbered References and downloaded `word/document.xml` agreed. The example stayed literal, the evidence read `[1, page 4]`, and Ahrens received `[2]`. Both titles appeared in order. With the locator inside the brackets and Ahrens omitted, Ye retained the sole reference. The saved draft stayed unchanged.
- **Review and insertion.** Both decision orders worked for both locator forms. The original ambiguous markers had distinct names, numbered occurrences, highlighted selections and surrounding sentences. Cite inserted a live marker next to an identical literal. See `office_word_pane.ts:132–152` and `word_review.ts:61–113`.
- **Data path.** `word_citations.ts:51–85,122–172` projects explicit edits and checks positions, source IDs, ordered keys and locator fields. `office_word_pane.ts:487–504,669–696` checks a detached copy before either save path. Browser substitutions run backwards in `word_browser.ts:22–40`. Native code validates ranges, resolves live IDs and writes atomically in `crates/folio-app/src/engine_word_citations.rs:149–181,222–311`.

## Evidence and limits

All 83 tests in the four Word unit files passed serially on Node 22. Seven targeted cases in `apps/desktop/e2e/word_integrity.spec.ts:451–537` passed in 1024×576 high-contrast Chrome, including the review accessibility check. An independent 630-case probe placed live citations on both sides of imported literals in two paragraphs. It varied first-use order, locators, punctuation and Unicode. Every converted XML matched the preview plan’s XML, preserved both examples and numbered all four live uses correctly.

Chrome used disposable contexts, synthetic data, blocked outside requests, muted audio and an in-memory clipboard on loopback port 45848. I reviewed the native path statically. No build, full suite, OS clipboard, Tauri session, Word or LibreOffice. Live Word fields remain outside this lane.
