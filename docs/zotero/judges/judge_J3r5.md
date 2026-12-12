# Judge J3r5 · Citing and reader

Reviewed `baf088728feaa06f96b0f534e7e9ace5614fcc7b`, including the fixes in `3355a6f`, against the Z4 and Z5 ledgers and the judge brief. The known by-cite name forms in Elsevier Harvard are accepted.

| Category | Round 4 | Round 5 |
|---|---:|---:|
| A Correctness | 8.7 | 8.9 |
| B Parity | 8.3 | 9.0 |
| C Guardrails and security | 9.5 | 9.5 |
| D Data safety and sync | 9.5 | 9.1 |
| E UX and accessibility | 9.5 | 9.5 |
| F Code quality and tests | 9.0 | 9.3 |

**Verdict · Further fixes required.** Zero blockers. A, B, D and F are below 9.5.

## Checks run

- Rust, Windows, stable 1.100. `cargo test --locked -p folio-citations -p folio-pdf` passed all 95 citation and 12 PDF tests.
- Desktop, Windows, Node 26.13.1. Of 43 targeted InCite, CAYW, reader annotation and citing unit tests, 42 passed and one failed on CRLF source text.
- Ran the repository's 23-item, 22-cluster probe with ten official styles downloaded to a temporary folder. Also compared citation output with standalone citeproc-js 2.5.0 using those XML files in that folder. Additional checks used the official Annual Reviews Author-Date style and mixed-language records in Chicago 18. All styles rendered. No licensed styles or reference processor code were added to the repository.

## Round-4 results

The probe confirmed APA initials in mixed-Smith citations and reference entries, comma grouping across years, the paired undated suffixes, and the bibliography-order suffix assignment for the corporate author. Chicago renders the edited handbook with full names and the editor label. The sampled APA, AMR, AMA and NLM results preserve name particles. The French colon and IEEE spacing issues are fixed in the probe. The repository contains targeted in-tree regressions and an official-style probe that downloads its fixtures. Citeproc-js still differs on some styles’ undated suffixes and citation ordering, so this is evidence about the targeted fixes.

## Findings

1. **Major · English titles can lose title case in mixed-language citations.** `crates/folio-citations/src/csl_engine.rs:274–291, 598–647`. In the official Chicago Author-Date style, English and French title-only records both titled `a common phrase and` produce a lowercase English occurrence in a shared cluster. The English record renders `A Common Phrase And` alone. The shared-cluster rule checks whether any French record contains the current text, so equal values are indistinguishable. Pass each rendered span its originating cite item's language through sorting and grouping. Test matching titles across languages and use distinct dates to exercise both visible titles in the same citation. [CSL 1.0.2 title case](https://docs.citationstyles.org/en/stable/specification.html#title-case-conversion)
2. **Major · Year-suffix ranges are missing in installed styles.** `vendor/hayagriva/src/csl/mod.rs:1487–1536`. Annual Reviews Author-Date gives `(Smith 2020a,b,c)` where the reference produces `(Smith 2020a–c)`. With a locator on the second cite, Folio retains the page number and still suppresses the year of that cite. Implement the ranged mode and the CSL fallback to year-only collapsing for a cite with a locator. Exercise three consecutive suffixes, a gap and an intervening locator. [CSL 1.0.2 collapsing rules](https://docs.citationstyles.org/en/stable/specification.html#cite-collapsing) · [Annual Reviews style](https://github.com/citation-style-language/styles/blob/master/annual-reviews-author-date.csl)
3. **Major · Replacing an annotated PDF can damage the previous file if the save fails.** `apps/desktop/src-tauri/src/cmd_files.rs:44–52`. The export uses `fs::write` on the chosen path, truncating an existing PDF before its replacement has been written. A write failure can leave the user without the last saved copy. Use the atomic writer already used for text exports in the same module and check replacement and failure handling.
4. **Minor · Attached subtitle colons and uppercase stop words bypass title-case rules.** `crates/folio-citations/src/csl_case.rs:336–395`. Chicago renders `A study:the Second Topic To` for `a study:the second topic to`. The reference produces `A Study:The Second Topic To`. Both render `How THE iPhone AND IBM Moved To`, retaining interior uppercase stop words despite CSL’s stop-word rule. Separate subtitle colons from actual identifiers and addresses. Apply the interior stop-word rule while preserving acronyms, mixed case and protected spans. [CSL 1.0.2 title case](https://docs.citationstyles.org/en/stable/specification.html#title-case-conversion)
5. **Minor · The InCite source-contract test fails on CRLF checkouts.** `apps/desktop/tests/unit/incite_popup_a11y.test.ts:26–28`. The LF-only end marker fails to match on Windows, so the slice extends through the final `renderModal()` and fails despite the input handler using `renderList()`. Normalize line endings and assert the markers were found, or exercise the handler directly.
