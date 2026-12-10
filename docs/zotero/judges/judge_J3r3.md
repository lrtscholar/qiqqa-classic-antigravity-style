# Judge J3r3: round 3 for Z4 (citing), Z5 (reader), Z8 items 4 and 6

Checks run:
- `cargo test -p folio-citations -p folio-pdf`: 66 and 12 tests, all pass.
- 13 lane unit files (cayw_rendered, incite_popup_a11y, reader_annot_pdf_core, cite_cores, fix_round1_f3, csl_render, csl_item, csl_latex, csl_roles_nocase, bib_lint_fixes, keymap_core, reader_annot_core, qiqqa_incite_state): all pass.
- A fresh probe outside the repo (`/tmp/j3r3`) calls `render_csl_items` with official styles downloaded today: APA 7, Chicago 18 author-date and notes, AMR, MLA 9, IEEE, AMA 11, APSA, Elsevier Harvard, and NLM citation-sequence (Vancouver's parent; Vancouver itself is a dependent style).
- A second probe calls hayagriva 0.10.1 directly, to tell engine bugs from wrapper bugs.

| Category | R2 | R3 |
|---|---|---|
| A Correctness | 8.8 | 9.0 |
| B Parity | 8.3 | 8.6 |
| C Guardrails and security | 9.2 | 9.5 |
| D Data safety and sync | 9.0 | 9.5 |
| E UX and accessibility | 8.8 | 9.3 |
| F Code quality and tests | 9.0 | 9.1 |

Verdict: **does not pass**. Categories A, B, E and F are still below 9.5.

## Round-2 findings

| # | Status | Evidence |
|---|---|---|
| 1 Case transforms in rich text | **Partly fixed** | APA, AMR, IEEE and AMA are correct, and so are inner capitals that are not in the last word. In title-case styles the fix fails in many cases (see Major 1). |
| 2 Punctuation, "And", MLA disambiguation | Fixed | Probe output: `[WWW Document]. URL`, `324–338. https`, `SMJ.`, `Past, Present, and Future` and `(Smith, “First of Two”; Smith, “Second of Two”)`. |
| 3 Pull/CAYW workflow | Fixed | The API switch (`cite_settings_ui.ts:317`) reports failures through `desktopStep`. Also present: a URL builder, a curl command with `$FOLIO_TOKEN`, and a warning about committing the token. |
| 4 Print of edited or deleted imports | Fixed | `reader_annot_io.ts:201-216`: pages with replaced originals render with annotations off, and the other annotations are copied back. Tested in `reader_annot_pdf_core.test.ts`. |
| 5 Orphaned pop-ups and replies | Fixed | `annot_export.rs:550-591` runs `with_dependents` until nothing more is found. Tested. |
| 6 Non-atomic auto-export | Fixed | `atomic_write.rs`: temporary file, sync, rename, folder sync, symlink followed. `cmd_files.rs:62` uses it. |
| 7 InCite popup accessibility | Fixed | Dialog, combobox and listbox in `qiqqa_incite_popup.ts:77-115`. The chord comes from the keymap, and labels are in sentence case. The test only checks the source with regular expressions. |
| 8 CAYW formats | Fixed | `formatted-citation`, `formatted-bibliography`, `json` and `selected=1` are added (`cayw_answer.ts`). They are token-gated (`connector_cite.rs:425-428`), and the HTML output is escaped by the engine. |

**Post-processing regressions:** none. These all come out correct: `U.S.`, `et al.`, `Inc.` before the style's period, `Washington, D.C.`, `etc.`, `i.e.,`, `e.g.,`, `Wait...`, `Why now?!`, `Colon at end:` (gives `end.`), `C++ …; or,`, `www.example.com.,` (IEEE), DOIs, URLs and `&amp;`. The only gap: `“See Doi:10.1000/xyz..”` in Chicago keeps its double period, because the `in_url` guard (`csl_punct.rs:108-123`) also covers user text. The disambiguation probe cluster changes no year suffixes, numbers or note positions in any style tested.

## Findings

### Major

1. **Title case still lowercases acronyms and inner capitals.** It happens when the title's last word is in capitals or is an abbreviation, and sometimes for the whole title. The output is wrong in Chicago author-date, Chicago notes, MLA and APSA. Probe results:
   - `Firms' strategies in the NHS` becomes `Firms' Strategies in the Nhs`.
   - `R&D spending at IBM` becomes `R&D Spending at Ibm`.
   - `Trade policy in the U.S.` becomes `Trade Policy in the U.s.`
   - `eBay, McDonald's and the NHS` becomes `Ebay, Mcdonald's and the Nhs`.
   - `…COVID-19 and AT&T in the NHS` has `mRNA, iPhone` become `Mrna, Iphone`.

   Cause: `CaseFixes::for_item` (`csl_case.rs:327-363`) predicts hayagriva's output with `Case::Title(TitleCase::default()).transform(value)`, and `fix` (`:370-376`) only replaces an exact match. Called directly, hayagriva's transform gives `Smith Versus the NHS`. The rendered run says `Smith Versus the Nhs`, because hayagriva cases text as it is pushed, piece by piece. So the prediction does not match, and no fix is applied. The tests (`csl_engine_tests_case.rs`) never end a title with a capitalised word and never use the official Chicago style.

   **Fix:** stop predicting hayagriva's output. Find each field in the rendered runs by comparing case-insensitively (marks ignored) with the original value, then write `apply(case, …)`. A simpler option is to strip `text-case` from the style before parsing and apply the case yourself. Add regression tests with official Chicago and MLA for titles that end in `NHS`, `U.S.` or `IBM`, and for titles that contain `'` or `&`.

2. **The NLM/Vancouver style drops every author** when an item has no editor. Examples: `1. One. BMJ. 2015 ;9:5–6.` and `3. Three. P; 2015.` This is a hayagriva 0.10.1 bug: the direct hayagriva probe gives the same output. It is set off by `<names variable="author">` with no `<name>` child (`nlm-citation-sequence.csl:161`). Adding `<name/>` to that element brings the authors back (`/tmp/j3r3/nlm_fixed.csl`: `1. Kay J. One. …`). Vancouver is the main style in medicine, and Zotero renders it correctly.

   **Fix:** while preparing the style, add `<name/>` to every `<names>` that has no `<name>` child, inheriting the options. Add a test with the official NLM style.

### Minor

3. **Other engine output errors** (hayagriva bugs; neither this round nor round 2 checked them):
   - Elsevier Harvard ignores the `delimiter="; "` layout and writes `(O'Reilly and Tushman, 2013, p. 330, Roe, 2001)`. The cause is `collapse="year"` with `cite-group-delimiter=", "`.
   - Chicago author-date writes `Harvard Business Review 9 : 5–6` when there is no issue.
   - NLM writes `2013 Nov ;27(4)`.
   - A Chicago notes short note ending in a title writes `Smith, “Second of Two”.` with the period outside the quotation mark.

   **Fix:** extend `csl_punct` to remove a space before `:`/`;` when a digit or letter comes first, and to move a final `.`/`,` inside a closing `”` for `en-US`. Work around the cite-group delimiter where the authors differ, or list it as a known limit in the style manager. Report all of these upstream.

4. **Title-case stop words follow only the 26-word CSL list** (`csl_case.rs:18-21`). citeproc-js, and so Zotero, also lowercases `vs.`, `v.`, `versus`, `about`, `between`, `through` and similar words. The result here is `Firms Vs. Markets`, `Smith V. Jones` and `A Question About Ibm`. **Fix:** use the longer preposition list.

5. **Straight quotes inside quoted titles are not converted.** The result is `“The "Real" NHS…”`, where Chicago and MLA need `‘Real’`. **Fix:** in the post-processing pass, change inner `"…"` to single curly quotes inside `“…”`.

6. **Some tests only search the source text.** `incite_popup_a11y.test.ts` checks the markup with regular expressions, which says nothing about how the popup behaves. The InCite popup also re-renders the whole dialog on every keystroke (`qiqqa_incite_popup.ts:181-187`), and Tab can move focus out of an `aria-modal` dialog. **Fix:** add a focus trap and update the list in place, as the CAYW picker does.

Z8 items (InCite with CSL styles, retraction banner): no new problems beyond Minor 6.
