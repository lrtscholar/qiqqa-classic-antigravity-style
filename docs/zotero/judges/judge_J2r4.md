# Judge J2r4: Z2 library model and Z8 items 3 and 5 (round 4)

Checks run:
- `cargo test -p folio-citations -p folio-store -p folio-sync -p folio-model`: 85 + 4 + 24 + 55 passed, 0 failed.
- `cargo test -p folio-app bibtex_import`: 2 passed.
- Unit tests `csl_latex`, `csl_latex_round3`, `csl_item`, `csl_roles_nocase`, `library_fix_round1` and `library_model`: 42 passed.
- I re-ran the round-3 probes p1 to p5 in `/tmp/j2r4`. New probes: p6.ts, plus a scratch crate `/tmp/j2r4/probe` that calls `csl_to_bibtex`, `csl_to_ris`, `render_csl_items`, `latex_to_rich`, `bibtex_entry_sources` and `bibtex_rich_fields`.

## Round-3 findings

| # | Status | Evidence |
|---|---|---|
| 1 Trash read before its record | Fixed | `oplog.rs:515-528` and `:552-562`, `collections.rs:363-390`. I traced these orders: trash then create, create then trash, trash then a newer create, trash then a restore (a restore is an upsert with `deleted_hlc` none, `engine_desktop_collections.rs:399`), and trash then an edit made while trashed. Each gives the same result as one sorted pass. A purge clears the pending row. Three new tests, two of them run in both orders. |
| 2 `a < b > c` read as markup | Partly | `a < b > c` and `x<y and z>w` are now literal in TS and Rust. A stray `<` still swallows the next real tag (new finding 1). |
| 3 Family-only names with spaces | Fixed | `{World Health Organization}` in BibTeX and `AU  - World Health Organization` (no comma) in RIS, in both TS and Rust. `Plato` stays `Plato,`. |
| 4 Case protection inside formatting | Fixed | In TS and Rust, `\emph{The {DNA} book}` and `{\em The {DNA} x}` import as `<i>The <span class="nocase">DNA</span> …</i>` and export back exactly. `\mkbibquote` and `\enquote` become curly quotes. |
| 5 Flattened `bibtex_raw` | Fixed (one edge case: new finding 2) | TS stores `cslToBibtex(recordToCsl(r))` (`library_import.ts:76-77`). Rust stores the entry text with the `@string` definitions it uses (`bibtex.rs:91-129`). Rich container title and abstract are kept in `csl_json`. |

## Scores

| Category | Score |
|---|---|
| A Correctness | 9.4 |
| B Parity | 9.5 |
| C Guardrails and security | 9.6 |
| D Data safety and sync | 9.6 |
| E UX and accessibility | 9.5 |
| F Code quality and tests | 9.5 |

Pass bar not met: A is below 9.5.

## Findings

### Minor (upper end)

1. **A stray `<` makes the next real tag literal, so markup leaks into the bibliography, BibTeX and RIS.** Both readers take everything from a `<` to the next `>` as one tag candidate. When that candidate is not a tag, they push the whole span as text and continue after the `>`. TS: `csl_latex.ts:78-97`, `pushText(s.slice(lt, gt + 1)); i = gt + 1`. Rust: `csl_rich_text.rs:54-98`, `out.push_str(&after[..=gt]); rest = &after[gt + 1..]`. Rust `rich_to_latex` and the CSL engine share this encoder. Probes, identical in TS and Rust:
   - The CSL engine renders the title `p < 0.05 in <i>E. coli</i>` as bibliography text `P < 0.05 in <i>E. Coli</i>`, with literal tags and no italics.
   - `1 < 2 <i>it</i>` exports as `title = {1 < 2 <i>it</i>}` and `TI  - 1 < 2 <i>it</i>`.
   - `<i>a < b</i>` exports as `\textit{a < b</i>}` and `TI  - a < b</i>`.

   Titles such as "p < 0.05" and "n < 10" are common in the sciences. Also, an unclosed `<b>` is taken as markup (`use the <b> tag` gives `use the \textbf{ tag}`, and the plain text drops "<b>"). Uppercase `<I>` is also accepted.

   **Fix:** when the candidate is not a tag, push only the `<` and continue scanning at `lt + 1` (TS) or `lt + 1` in `rest` (Rust). Optionally, treat an opening tag as markup only when its close follows. Add `1 < 2 <i>it</i>`, `<i>a < b</i>` and `p < 0.05 in <i>E. coli</i>` to `csl_latex_round3.test.ts`, to Rust `hostile_titles_round_trip`, and to one engine render test.

### Minor

2. **Nested `@string` definitions are left out of the stored entry text, and rich text from an abbreviation is not kept.** `bibtex.rs:97-110` collects only the abbreviations an entry uses directly. Probe: given `@string{jn={Journal of {DNA}}}`, `@string{pub="Quoted " # jn}` and an entry that uses only `publisher=pub`, the stored `bibtex_raw` is `@string{pub = "Quoted " # jn}` plus the entry. Re-parsing it fails with `UnknownAbbreviation("jn")`. Also, `journal=jn` gets no rich `container-title`: `bibtex_rich_fields` returned `[]`, so `{DNA}` loses its case protection in the item data.
   **Fix:** add used abbreviations' own abbreviation chunks to the list until nothing new is found (keep definition order). Resolve abbreviations in `raw_bibtex_fields` before calling `latex_to_rich`. Add a test.

3. **Test gap.** No test puts a literal `<` before or inside a real tag, which is how finding 1 got through round 3. The new sync tests are good: they compare a split replay with one sorted pass in both orders.

## What holds up

- The pending-trash design is small and correct. It keeps only the newest trash. It is applied only when the record is missing. A newer upsert overrides it, and a purge clears it.
- The LaTeX import and export layer gives identical TS and Rust output on every probe input except finding 1, which affects both the same way.
- File sizes are within the limit: `csl_latex.rs` 725, `oplog.rs` 626, `collections.rs` 748, `engine_desktop_library.rs` 826.
- The Z8 items 3 and 5 code has not changed since round 3, and its tests still pass.
