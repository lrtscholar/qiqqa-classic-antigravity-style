# Judge J3r8 · Citing and reader

Reviewed commit `470ce733c2fc9dc2fb993f13a2c22b3b47f134ee` against the Z4 and Z5 ledgers and round-7 finding.

| Category | Round 7 | Round 8 |
|---|---:|---:|
| A Correctness | 9.3 | 9.6 |
| B Parity | 9.3 | 9.5 |
| C Guardrails and security | 9.5 | 9.5 |
| D Data safety and sync | 9.6 | 9.6 |
| E UX and accessibility | 9.5 | 9.5 |
| F Code quality and tests | 9.4 | 9.6 |

**Verdict · Pass.** All six categories meet 9.5. Zero blockers and zero majors.

## Findings

1. **Minor · Chicago groups and orders one title pair differently from the reference processor.** The plain grouping key at `vendor/hayagriva/src/csl/mod.rs:372` combines the protected and unprotected title pair, yielding `(A Common Phrase And 2021b, 2021a)`. The same model and official Chicago style in citeproc-js produce two groups, ordered `2021a` then `2021b`. Both Folio suffixes point to distinct bibliography entries, and both standalone citations carry the corresponding suffix. For exact reference formatting, add this official-style fixture to grouping and sorting tests, and adjust those keys separately from the formatted ambiguity comparison.

## Verification

- The round-7 major is closed. `crates/folio-citations/src/csl_engine.rs:277–307` applies each cited item's language and decodes protected text in the escaped formatted comparison. Protection itself disappears from the comparison, and visible formatting remains. Tests at `crates/folio-citations/src/csl_engine_tests_title.rs:381–427` cover the protected/unprotected pair, equivalent italic markup across protection boundaries, and genuinely distinct italic and plain text.
- Independently rendered all eleven official styles with the 23-item, 22-cluster fixture. Every output matched round 7. The Chicago adversarial probe assigned two suffixes to the protected/unprotected pair, and the mixed English/French cluster preserved both displayed titles. Annual Reviews rendered a consecutive range, preserved a suffix gap, and kept the full year with a locator.
- All 101 citation and 12 PDF Rust tests passed. All 35 targeted Node 22 tests passed for the reader, InCite and rendered CAYW, including the CRLF source check.
- Traced annotated PDF saving through the desktop worker to the atomic writer at `apps/desktop/src-tauri/src/cmd_files.rs:25–56`. With a Windows destination open without delete sharing, replacement failed, the previous bytes survived, and the temporary file was removed. Retrying after the handle closed replaced the file.
