# Judge J2r3: Z2 library model and Z8 items 3 and 5 (round 3)

Checks run: `cargo test -p folio-citations -p folio-store -p folio-sync -p folio-model` (66 + 4 + 24 + 52 passed, 0 failed). Unit tests `csl_latex`, `csl_item`, `csl_roles_nocase`, `library_fix_round1` and `library_model` passed (38 tests). I re-ran the BibTeX/LaTeX/RIS probes in `/tmp/j2r3`: TS through `bibtexFieldsToCsl`, `cslToBibtex`, `cslToRis`, `latexToRich` and `recordToBibtex`. The Rust probe was a scratch crate calling `csl_to_bibtex`, `csl_to_ris` and `parse_bibtex_entries`.

## Round-2 findings

| # | Status | Evidence |
|---|---|---|
| 1 LaTeX escaping and rich text | Fixed | Probe: `Profit \& loss: 50\% of \textit{E. coli}` imports as `Profit & loss: 50% of <i>E. coli</i>` and exports back exactly, in both TS and Rust. `_ # ~ ^ \ { }` are escaped. Ligatures are broken (`-{}-`). URL and DOI stay verbatim. |
| 2 Markup leaking into BibTeX and RIS | Fixed (one edge case: see 2 below) | Both sides now parse the markup. Small caps become `\textsc{Caps}` and nocase becomes `{DNA}`. RIS TI has no tags. |
| 3 Replay ignored change clock | Fixed for records present (gap: see 1 below) | `oplog.rs:510-545` plus `document_content_clock`. `tests_replay_lww.rs` covers three cases, each in both arrival orders, compared with a one-pass replay. |
| 4 Legacy marks into the first library | Fixed | `library_marks.ts:80-105` moves only the records that `library_records_present` reports (`engine_desktop_collections.rs:53`, scoped by `library_id`). Cross-library pairs stay local. |
| 5 Files over 1,000 lines | Fixed | `csl_export.rs` 489, `csl_latex.rs` 679, `folio-model/lib.rs` 838, `library_tree_ui.ts` 731. |
| 6 Tree semantics | Fixed | Nested `treeitem`/`group`, `aria-selected`, `aria-level`, `aria-expanded`. Section groups have `aria-label`. Listbox pickers have one tab stop and `aria-disabled` on "(here now)". The 24px toggle is aria-hidden. The e2e test "keyboard alone" drives arrows, Enter and Shift+F10, and the picker. |
| 7 Held purge held its whole log | Fixed | `oplog.rs:303-308` holds only the purge (`purge:<id>`). `apply_waiting_purges` rechecks it each pass, applies it after the limit and logs each wait. |

## Scores

| Category | Score |
|---|---|
| A Correctness | 9.5 |
| B Parity | 9.4 |
| C Guardrails and security | 9.6 |
| D Data safety and sync | 9.4 |
| E UX and accessibility | 9.5 |
| F Code quality and tests | 9.5 |

Pass bar not met: B and D are below 9.5.

## Findings

### Minor (upper end)

1. **A move to the trash that arrives before its record is lost, and replay order still changes the result.** In `oplog.rs:536-545`, `soft_delete_document` (`documents.rs:272`) is an `UPDATE` that touches no row when the record is not here yet. `record_document_change` is skipped for a missing record. Example: this device reads device B's log (B trashed record X at t2) in one pass, then device A's log (A created X at t1) in a later pass. X ends up live here. A device that read both logs in one sorted pass has X trashed. Nothing repairs this later. The next edit of X here (newer, `deleted_hlc` none) then restores X on every device without anyone asking. This contradicts the lane's claim that "two-pass replay then gives the same record as one sorted pass".
   **Fix:** when the record is missing, record the trash anyway, either as a change clock plus a pending `deleted_hlc` row, or by putting the trash on hold the way purge is. In `UpsertDocument`, when the change clock is newer than the upsert and comes from a trash, keep the record trashed. Add a test to `tests_replay_lww.rs` with the trash in pass 1 and the create in pass 2.

### Minor

2. **A non-CSL `<…>` run that names a tag after trimming is read as markup, and its text is lost.** `csl_latex.ts:24-25`, `:84` and the Rust twin (lane note 90) trim tag names. Probe in TS and Rust: the title `a < b > c` exports as `title = {a \textbf{ c}}`, and RIS `TI  - a  c`, so " b " is lost. CSL rich text is exact tags only (`<b>`, not `< b >`). The same applies to the non-CSL `<em>`, `<strong>` and `<sc>`.
   **Fix:** match only the exact CSL tags (no inner whitespace). Leave anything else literal (escaped in LaTeX). Add `a < b > c` and `x<y and z>w` to both round-trip tests.

3. **A family-only creator with spaces is written unbraced.** `cslToBibtex` and `csl_to_bibtex` write `{family:"World Health Organization"}` as `World Health Organization`. BibTeX (and Folio's own re-import, probe: `"Sons, O'Brien"`) splits it into a given name and a family name. RIS writes `AU  - World Health Organization,`. This shape is common in CSL-JSON from other tools; Folio's own RIS import turns it into `literal`. Zotero braces a creator that has no first name.
   **Fix:** when `given` is empty and `family` has a space, write `{…}` as for `literal`, and drop the trailing comma in RIS.

4. **Case protection nested inside formatting is dropped on import.** `latexToRich('\textit{a {B} c}', true)` returns `<i>a B c</i>`. So `\emph{The {DNA} book}` loses its nocase, and sentence-case styles lowercase it. `\mkbibquote{x}` also loses its quotes.
   **Fix:** apply `protect` to brace groups inside `\textit`, `\textbf` and `\textsc` arguments too, and map `\mkbibquote` to curly quotes.

5. **The desktop TS import stores a flattened `bibtex_raw`.** `library_import.ts:75` passes `recordToBibtex(r)`, which is built from plain `r.title`. Probe: `The {DNA} of \textit{E. coli}` is stored as `title = {The DNA of E. coli}`. The item data keeps the rich title (`update_document_csl`), so exports are right. The raw BibTeX view and any reader of `bibtex_raw` see the protection removed. The Rust importer (`engine_desktop_library.rs:182`) does the same and restores only the title's markup (not container or abstract).
   **Fix:** store `cslToBibtex(recordToCsl(r))`, or the original entry text, as `bibtexRaw`.

## What holds up

- The LaTeX layer is a real parser in both TS and Rust, with identical output on every probe input.
- The content clock, the per-op purge hold, per-library mark migration and the tree pattern are sound and tested.
