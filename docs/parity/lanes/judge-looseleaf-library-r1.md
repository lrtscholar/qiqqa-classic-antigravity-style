# Looseleaf Home and Library review, round 1

**Hold.** Independent review of `a338389` against `b6aeebf`, including `a0657dd` and `1401265`. One blocker. All paths below are relative to `apps/desktop/`. The first two findings predate this styling change and affect whether commands act on the highlighted papers.

| Category | Score / 10 | Evidence |
| --- | ---: | --- |
| A Correctness | 8.4 | Table geometry works. Selection and actions diverge. |
| B Parity | 8.8 | The three panes, child controls and sort display work. Keyboard and range selection disagree with the displayed order. |
| C Guardrails and security | 9.8 | Local styles and authored icons. No new dependency, network access or unsafe input path found. |
| D Data safety and sync | 8.2 | A new note persisted against the wrong article. No storage format change. |
| E UX and accessibility | 9.0 | Cohesive paper surfaces, visible selection and distinct high contrast. Focus and enlarged controls need work. |
| F Code quality and tests | 9.1 | Real geometry assertions. Selection, sorting and filter transitions need broader coverage. |

## Findings

1. **Blocker — A new child note can be saved under the wrong paper.** `src/qiqqa_library.ts:386–401` updates the highlighted row and inspector in place. `src/zotero_layout_ui.ts:72–80,275–293,323–337,435–437` retains the initial toolbar target and expansion ID. In Chrome, clicking *The Visual Display of Quantitative Information* after `doc-fsrs` changed the item pane to `doc-vanilla`. Add attachment stayed disabled. New note still named the previous paper and saved `frontmatter.docId=doc-fsrs`. The native attachment call also takes the passed ID at `src/main_actions.ts:152–166`. Read one live selection when invoking actions, refresh attachment eligibility on every change and test the saved ID in both directions. At `src/qiqqa_library.ts:194–198`, avoid falling back to a filtered-out paper when resolving the current row. Test filtering to zero results.
2. **Major — Secondary sorting changes presentation alone.** `src/zotero_layout_ui.ts:220,230` renders a sorted copy. `src/qiqqa_library.ts:193,648–655,824–831` uses the original list for Shift and arrows. Date then Creator displayed five 2025 rows in order Beech, Cedar, XY-Cut++, Maple, Alder. Down from Maple selected XY-Cut++. Shift from Beech to Alder selected only the two endpoints. Compute the visible order once before deriving `filteredDocs`. Exercise ties, keyboard selection and batch targets.
3. **Major — Sorting a distant column loses keyboard focus and scroll position.** `src/library_table_view.ts:118` and `src/styles/library_v2.css:22` add horizontal overflow. `src/library_interactions.ts:133–142` replaces the header on sort. In compact mode with DOI at 1280 × 800, Enter on Pages moved focus to the body and reset the horizontal offset from 386 to 0. Pages began at x=1032 beyond the pane edge at x=948. Restore focus and horizontal position on replacement. Test repeated keyboard sorting and preserve both offsets on table window changes at `src/qiqqa_library.ts:809–819`.
4. **Minor — Collections crowds New at large type.** `src/library_tree_ui.ts:212–213` and `src/styles/looseleaf_library.css:410–418` put a scaled label beside a fixed action. At 1024 × 750, compact 150% dark graph paper, the arrow wraps above the label and the audit reports 124 of 127 pixels. Allow the two controls to reflow separately. Check the shared 25px vertical tab strip at `src/styles/qiqqa_classic.css:660–687` too. Its labels measured 24 of 27 pixels.

## Verification and limits

I ran one isolated Chrome session on the supplied production build with disposable BibTeX fixtures. The header and cell edge checks in `e2e/library_table_checks.ts:4–21` passed on both tables, in high contrast and near the end of a 298-record classic catalog. The Home and Library screenshots showed warm sheets, tape, a clipped ruled pad, blue ink and consistent yellow selection on sage. High contrast retained its own palette. The normal-scale audits were clean. At 150% the shared audit also reported a wrapped status bar. The screenshot shows one 40px row, exceeding the fixed 36px threshold in `e2e/fixtures.ts:354`.

No page errors or external requests. I inspected tag filtering, native attachment and existing regression tests in source. I did not run native code, a full persona suite or sync. Recheck the specific failures on a corrected build before sign-off.
