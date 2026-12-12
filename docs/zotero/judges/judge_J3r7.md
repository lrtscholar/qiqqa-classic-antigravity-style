# Judge J3r7 · Citing and reader

Reviewed commit `c3413e33a48f52e2831ea94833b7e780486fd111` against the Z4 and Z5 ledgers and the round-6 findings. The documented `by-cite` behavior and short uppercase preservation are accepted.

| Category | Round 6 | Round 7 |
|---|---:|---:|
| A Correctness | 9.2 | 9.3 |
| B Parity | 9.1 | 9.3 |
| C Guardrails and security | 9.5 | 9.5 |
| D Data safety and sync | 9.6 | 9.6 |
| E UX and accessibility | 9.5 | 9.5 |
| F Code quality and tests | 9.4 | 9.4 |

**Verdict · Further correction required.** Zero blockers and one major finding.

## Finding

1. **Major · Invisible case protection still defeats citation disambiguation.** In `crates/folio-citations/src/csl_engine.rs:277–295`, the comparison callback decodes the rich text of plain grouping keys, while the formatted ambiguity key from `vendor/hayagriva/src/csl/mod.rs:1378` retains occurrence-specific protection markers assigned in `crates/folio-citations/src/csl_rich_text.rs:200–213`. In Chicago author-date, English books issued in 2021 titled `a common <span class="nocase">Phrase</span> and` and `A Common Phrase And` both render as `(A Common Phrase And 2021)` when cited alone. Their bibliography entries are identical. The same data and official style in citeproc-js produce 2021a and 2021b in the citations and bibliography. Compare formatted output after restoring protected text and removing its invisible markers. Reuse the engine's rich-text decoder so real typographic distinctions such as italics remain available to the comparison. Add the protected/unprotected pair to the casing and disambiguation regression.

## Checks run

- Windows Rust stable 1.100. All 99 citation and 12 PDF crate tests passed. All 42 targeted Node 22 citation, InCite, CAYW and reader tests passed on the CRLF checkout.
- Rebuilt the scratch probe against this checkout and ran all eleven official CSL styles. The 22 cites and 23 entries per style matched the saved round-6 stock output. The mixed-language Chicago cluster rendered both titles. An unmarked English title pair that converges after casing received matching 2021a and 2021b suffixes. Annual Reviews author-date rendered `2020a–c`, kept a gap as `2020a,c` and kept the full year for a locator. Official styles and the standalone reference processor stayed outside the repository.
- Traced the reader's annotated PDF export through the desktop worker to the atomic writer. An independent Windows check denied delete sharing on the destination. The write failed, retained the old bytes and left no temporary file. Retrying after the handle closed replaced the destination. Verified the InCite test normalizes the checkout's source line endings before finding the handler boundaries.
