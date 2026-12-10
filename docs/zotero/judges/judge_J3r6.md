# Judge J3r6 · Citing and reader

Reviewed commit `4541796a9aa44e58139a7416aa0c093c0dd4b3f1` against the Z4 and Z5 ledgers and the round-5 findings. The documented `by-cite` behavior is accepted.

| Category | Round 5 | Round 6 |
|---|---:|---:|
| A Correctness | 8.9 | 9.2 |
| B Parity | 9.0 | 9.1 |
| C Guardrails and security | 9.5 | 9.5 |
| D Data safety and sync | 9.1 | 9.6 |
| E UX and accessibility | 9.5 | 9.5 |
| F Code quality and tests | 9.3 | 9.4 |

**Verdict · Further fixes required.** Zero blockers. A, B and F are below 9.5.

## Findings

1. **Major · Title-substituted names group across languages when the rendered titles differ.** `vendor/hayagriva/src/csl/mod.rs:351–357` compares names before the language-aware conversion in `crates/folio-citations/src/csl_engine.rs:271–280`. Official Chicago author-date correctly renders an English and a French book titled `a common phrase and` differently in separate citations. With distinct years, the combined Folio cluster reads `(A Common Phrase And 2021, 2020)` while citeproc-js reads `(A Common Phrase And 2021; a common phrase and 2020)`. The French title is lost from the cluster. Use the normalized visible names output, including each item's language for substituted titles, for the group key. Cover the real style or its grouping structure in the regression. [CSL cite grouping](https://docs.citationstyles.org/en/stable/specification.html#cite-grouping)
2. **Major · Distinct records whose titles converge after casing can have identical cites and bibliography entries.** `vendor/hayagriva/src/csl/mod.rs:1334–1361` compares speculative output before its text case is applied. Two English books from 2021 titled `a common phrase and` and `A Common Phrase And` both cite as `(A Common Phrase And 2021)` in Chicago and both bibliography entries show 2021. The reference processor distinguishes the entries with 2021a and 2021b in both views. Run the same case normalization when matching speculative cite output for disambiguation. A normalization hook keyed by the cited entry could share Folio's case function with both engine comparisons. [CSL disambiguation](https://docs.citationstyles.org/en/stable/specification.html#disambiguation)
3. **Minor · The short uppercase exception also preserves ordinary stop words.** `crates/folio-citations/src/csl_case.rs:387–395` keeps every uppercase stop word of at most two bytes in a mixed-case title. For example, `how TO teach students` renders as `How TO Teach Students` in Chicago. The reference processor agrees with this output, while the CSL stop-word rule calls for lowercase here. Apply the rule to unprotected tokens and preserve labels or acronyms through explicit `nocase`. Add coverage for interior `TO` and `IN`, protected labels, and words at title boundaries. [CSL title case](https://docs.citationstyles.org/en/stable/specification.html#title-case-conversion)

## Checks run

- Windows Rust stable 1.100. All 97 citation tests and 12 PDF tests passed. All 60 targeted Node 22 CSL, CAYW, InCite and reader annotation tests passed on the CRLF checkout.
- Rendered the repository's 23-item, 22-cluster fixture with all eleven official styles in a scratch directory. Annual Reviews author-date renders consecutive suffixes as `2020a–c`, keeps a gap as `2020a,c`, and keeps a full year with an intervening locator. Chicago renders the corrected attached subtitle colon and longer interior stop words.
- Exercised the exact file helper used by annotated PDF export on Windows with a destination open without delete sharing. Replacement failed, the previous file remained intact and the temporary file was removed. Once the handle closed, replacement succeeded. The CRLF InCite test now checks that both source boundaries were found.

