# Looseleaf Publisher independent review, round 1

| Category | Score / 10 |
| --- | ---: |
| A Correctness | 8.0 |
| B Parity with the Publisher brief | 8.6 |
| C Guardrails and security | 9.6 |
| D Data safety and sync | 8.1 |
| E UX and accessibility | 9.2 |
| F Code quality and tests | 9.0 |

**Below the 9.5 per-category pass bar.** Reviewed `18640b477c98fdc2113ddaa98e0b471e479053f0` against `ec59af0` on `codex/research-publisher`. The lane claims no new Zotero matrix rows. Frontend paths below are relative to `apps/desktop/src/`.

1. **Major — A citation can silently change papers.** `main_publish_view.ts:254–271,484–499` checks IDs at insertion, then retains only key text. A probe replaced a paper in place with a different ID under the same key during the Word save dialog. Publisher still dispatched `format_docx_file`. `crates/folio-app/src/engine_io_sync.rs:104–111` resolves only keys, bypassing the optional ID check at `engine_word_citations.rs:230–237`. Snapshot key/ID pairs before both dialogs and validate them against the native snapshot. Retain bindings for citations inserted through the picker and require review after reassignment before recompile.

2. **Major — Source and PDF freshness checks miss in-place edits.** `main_publish_view.ts:20–22,54–57,173–177,231–245`. Renaming a cited key while the source dialog was open still wrote the old Typst bibliography directive. With `#read("library.bib")`, changing manual tags during or after compilation still allowed `write_base64_file`. `main_library_model.ts:285–302` edits tags in place. The native bibliography includes tags and abstracts (`crates/folio-app/src/engine_desktop_docs.rs:1099–1105,1188–1199`). Include both in the fingerprint, compare it before saving, and regenerate or compare the actual text source before writing.

3. **Major — Formatting a Publisher DOCX violates Word section order.** `word_package.ts:14` ends the body with `w:sectPr`. The existing native formatter at `crates/folio-publish/src/lib.rs:384–396` inserts References paragraphs after those final section properties. Insert before the final body-level `w:sectPr` if present. Test the complete save → format → unzip sequence and assert element order.

4. **Major — Common source text produces broken exports.** `main_publish_view.ts:64–72,116–129`. A live citation followed by `// #bibliography("old.bib")` or a backtick example suppressed the real bibliography. In LaTeX, `= Main 50%` became `\section{Main 50%}`, commenting out its closing brace. Detect active Typst calls outside literals and comments. Escape ordinary prose and headings during conversion while preserving generated commands and deliberate math.

5. **Major — Valid dotted markers gain extra brackets.** `main_publish_view.ts:90–99,442–443` accepts dotted keys but `writing_markers.ts:30` excludes them from bracket groups. Actual Word XML and Pandoc downloads changed `[@foo.bar]` to `[[@foo.bar]]`. LaTeX emitted `[\cite{foo.bar}]`. Consume existing brackets exactly once and test all three file outputs.

6. **Minor — Style labels overpromise.** `main_publish_view.ts:122,271,370–376` maps Nature to author–year for LaTeX. The existing Word formatter supports only numeric and author–year. Show the effective mode for each format and keep Nature numeric.

7. **Minor — Native dialog failures look like cancellation.** `bridge.ts:478–495,509–524` catches errors as null. Publisher exits silently at `main_publish_view.ts:214,240,259,264`. Surface dialog failures separately from user cancellation.

**Verification.** All 15 focused Publisher, desktop-call and inline-style tests passed under Node 22.24.0. Additional in-memory probes used the lane’s miniature DOM and real DOCX packager. Native handlers and file formats were traced in source. Browser rendering, keyboard operation, native compilation, Word application behavior and builds were outside this review. Visible labels, status announcements, 30 px control minima, shared Looseleaf tokens, container breakpoints, desktop-only controls and image isolation are present. Drafts remain in memory per library with a visible save reminder. No repository changes, new dependencies or network requests.
