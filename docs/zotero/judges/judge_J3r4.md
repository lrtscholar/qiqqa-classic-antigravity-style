# Judge J3r4: round 4 for Z4 (citing), Z5 (reader), Z8 items 4 and 6

Checks run:
- `cargo test -p folio-citations -p folio-pdf`: 85 and 12 tests pass.
- Unit tests pass for incite_popup_core, incite_popup_a11y, cayw_rendered, reader_annot_pdf_core, cite_cores, csl_render, csl_item and qiqqa_incite_state.
- I re-ran the `/tmp/j3r3` probes (`probe`, `probe2`, `probe4`) against the current code with the 10 official styles. I also ran a new adversarial probe, `/tmp/j3r4/probe`, with `items.json`, `cl.json` and the small sets `a`–`e`, `f` and `small`. It has 23 items and 22 clusters, covering corporate authors, 21 authors, two items with no date by the same author, same author and same year, different authors with the same surname and year, particles, a French title, rich text and nocase, all capitals, an em dash, a `?` before a subtitle, editors only, a chapter with two editors, a newspaper article, a thesis, an in-press item, and DOI plus URL.
- To tell engine bugs from wrapper bugs, I compared against hayagriva 0.10.1 called directly (`probe3`).

| Category | R3 | R4 |
|---|---|---|
| A Correctness | 9.0 | 8.7 |
| B Parity | 8.6 | 8.3 |
| C Guardrails and security | 9.5 | 9.5 |
| D Data safety and sync | 9.5 | 9.5 |
| E UX and accessibility | 9.3 | 9.5 |
| F Code quality and tests | 9.1 | 9.0 |

Verdict: **does not pass**. All six round-3 findings are fixed, and the "after" column in z4.md matches what I see. The broader sample, though, finds disambiguation and collapse errors in APA, Chicago, AMR and APSA, the most-used author-date styles. Zotero renders all of these correctly.

## Round-3 findings
| # | Status |
|---|---|
| 1 Title case: acronyms and inner capitals | Fixed. `the NHS`, `IBM`, `U.S.`, `eBay, McDonald's`, `mRNA, iPhone`, `“The ‘Real’ NHS”`, `Replication of Smith et al.` |
| 2 NLM drops authors | Fixed. `1. O'Reilly CA, Tushman ML.`. AMA editors are back. |
| 3 Engine punctuation | Fixed. `9: 5–6`, `2013 Nov;27(4)`, `“Second of Two.”`, Elsevier `p. 330; Roe` |
| 4 Stop words | Fixed. `Firms vs. Markets`, `Smith v. Jones` |
| 5 Nested quotes | Fixed |
| 6 InCite popup | Fixed. The logic is in `qiqqa_incite_popup_core.ts` with behaviour tests. Tab is trapped (`qiqqa_incite_popup.ts:179-190`). The list updates in place. |

## Findings

### Blocker
1. **Two authors with the same surname and year lose their initials in the reference list.** APA, items `as` and `s1` (`/tmp/j3r4/b.json`):
   - Citation: `(Smith, 2020; Smith, 2020)`.
   - Bibliography: `Smith. (2020). Different Smith.` and `Smith. (2020). Alpha paper.`
   - APA requires `(A. Smith, 2020; J. Smith, 2020)`, with full initials in the bibliography.
   - Calling hayagriva directly gives the same output, so this is a hayagriva bug in `disambiguate-add-givenname`.
   - With more items in the set, the result changes: `Smith, A. (2020d)` follows Jane Smith's `2020a–c`, so a year suffix goes to a different person. Chicago gives `(Smith 2020a; Smith 2020b)` where it should use given names.
   - The bibliography must never change with disambiguation except for year suffixes.
   - **Fix:** patch hayagriva (Apache/MIT, so a vendored fork is allowed) so that given-name disambiguation applies only to citations and is checked per person, or run given-name disambiguation in the wrapper. Add tests with the official APA and Chicago styles.

### Major
2. **The wrong cite-group delimiter in year-collapse styles.** APA, AMR, APSA and Chicago author-date write `(Smith, 2018; 2020a; 2020b)`. CSL's default `cite-group-delimiter` is `", "`, so these styles should give `(Smith, 2018, 2020a, 2020b)`, as APA §8.12 shows.
   - Cause: hayagriva falls back to the layout delimiter (`hayagriva-0.10.1/src/csl/mod.rs:299-311`).
   - `fix_group_delimiters` (`csl_engine.rs:363-368`) returns early when the attribute is absent.
   - **Fix:** in `csl_style_prep::prepare`, set `cite_group_delimiter = Some(", ")` when `collapse` is a year mode and the attribute is unset. Add a test with the official APA style.

3. **A broken citation for two items with no date by the same author** (`c.json`):
   - APA gives `(Brown, n.d.; )`. With other items in the set, it gives `(Brown, n.d.-a; b)`.
   - AMR and APSA give `(Brown n.d.; )`, and Elsevier gives `(Brown, n.d., )`.
   - In the bibliography, the suffix lands on the access date: `May 1, 2024a` and `(accessed 5.1.24a)`.
   - Expected: `(Brown, n.d.-a, n.d.-b)`.
   - **Fix:** in collapse, treat an empty rendered year as "no collapse". Drop empty cites and their delimiters after rendering. Add a regression test.

4. **Year suffixes follow citation order, not bibliography order.** APA lists `World Health Organization. (2015b). Global…` before `(2015a). World…`. CSL assigns suffixes in bibliography sort order (by title here). The same happens in Chicago, AMR and APSA. **Fix:** after the first pass, re-letter the suffixes by bibliography position, or cite every item once in bibliography order in a hidden pre-pass, as the existing `disambiguation_probe` does.

5. **Chicago 18 (both styles) renders edited books without editor formatting.** The output is `S. R. Clegg, C. Hardy, W. R. Nord. 1996.` and the note `S. R. Clegg et al., Handbook…`. Expected: `Clegg, Stewart R., Cynthia Hardy, and Walter R. Nord, eds.`
   - Cause: in Chicago, the substitute `<names variable="editor"/>` sits inside a `<choose>`, and hayagriva does not inherit the name options there.
   - `csl_style_prep.rs:18-19,112` deliberately skips substitutes.
   - **Fix:** copy the parent `<names>`'s `<name>`, `<et-al>` and `<label>` into every substitute `<names>` that has no children, at any depth. Test with the official Chicago styles.

6. **Name particles typed in the family name are mishandled.** A family name of `van der Berg`, which is how Zotero stores it, becomes:
   - `Berg, A. van der` in APA, AMA and NLM.
   - `(Sartre, Berg, & de Gaulle, 2005)` in AMR and APSA.
   - APA and AMR set `demote-non-dropping-particle="never"`, and citeproc-js gives `van der Berg, A.` and `van der Berg`. Nothing in `apps/desktop/src` or `crates` handles particles.
   - **Fix:** before rendering, split leading lowercase particles into `non-dropping-particle` the way citeproc-js does, and keep the family name whole when it is literal.

### Minor
7. **The French colon is changed inside a French title.** `La distinction : critique…` becomes `La distinction: critique…`. Cause: `csl_engine.rs:332` decides `space_before_colon` from the render locale only. **Fix:** skip the colon rule inside spans of items whose `language` is French, or limit the rule to engine-inserted delimiters.
8. **Double spaces left in output.** IEEE gives `[Online].  Available:`, and AMR gives `Global tuberculosis report 2015.  no. WHO/…`. **Fix:** collapse runs of spaces in `csl_punct`.
9. **Gaps in the regression tests.** The new corpus uses self-written minimal styles. No test uses official styles for disambiguation, collapse, substitutes or particles, so findings 1–6 went unnoticed. **Fix:** add a fixture set of official styles (CC BY-SA, which is fine to bundle as test data) with expected strings checked against Zotero output.

Z5 (reader annotation import, export and print) and Z8 items 4 and 6 have no changes since round 3, and I found no new problems in them.
