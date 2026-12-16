# Looseleaf Home and Library review, round 2

**Hold.** Reviewed `74576dd` as integrated at `edcb7e8`. Paths are relative to `apps/desktop/`. The original stale single-click note and secondary-order defects are fixed. Three adjacent paths still let a user act on a different paper.

| Category | Score / 10 | Evidence |
| --- | ---: | --- |
| A Correctness | 8.7 | Single-click actions, attachment eligibility and sort order agree. Multi-selection and pending Sniffer lookups diverge. |
| B Parity | 8.9 | Optional three panes, child rows and keyboard sorting work. Ordinary click does not replace the highlighted range. |
| C Guardrails and security | 9.1 | Clean local assets. Child note lookup omits library ownership. |
| D Data safety and sync | 8.1 | I reproduced a tag on the prior paper and stale metadata imported into a different paper. |
| E UX and accessibility | 9.2 | Consistent surfaces and keyboard sort. The pane, selected count and accessible selection disagree. |
| F Code quality and tests | 9.2 | Strong regression tests, missing modifier-click and delayed-response cases. |

## Findings

1. **Blocker — Conflicting selections can tag the wrong paper.** `src/qiqqa_library.ts:670–692,701–713,718–719,895–902`, `src/zotero_layout_ui.ts:69–70,173–174,209,518–531`, `src/qiqqa_library_parity.ts:25–28,93–102`. In the three-pane Library I clicked `doc-fsrs`, then Ctrl-clicked `doc-vanilla`. Both were highlighted and marked selected to assistive technology. The count said one. New child note targeted FSRS, Delete offered Vanilla and each drag contained only the row under the pointer. A plain click on `doc-asreview` then pressing 1 applied the configured tag to Vanilla. A three-item Shift range followed by a click on a fourth produced four highlights and a three-item inspector. Use one ordered selection for the treegrid, with a separate anchor. Ctrl/Cmd toggles membership starting from the current row. Plain click or unmodified arrow replaces a range. Reconcile the inspector, single-parent actions, drag payload, tag, confirmation and focus immediately. Preserve Classic's explicit checkboxes. Test target IDs through both sequences.

2. **Blocker — A pending lookup can overwrite the next paper.** `src/qiqqa_sniffer.ts:339–353,364–374,426–436,485–501`. The new Library handoff isolates earlier state, but Next reuses the same object. I intercepted the Crossref request for Tufte, advanced to FSRS, then released a matching Tufte response. Import appeared on FSRS. Clicking it changed FSRS to *The Visual Display of Quantitative Information*. Bind each lookup to a generation, document, library and query. Invalidate responses on navigation, filter and query changes, and reject stale candidates again on import. Test Next and reversed response order with intercepted requests.

3. **Major — Child notes lose their library identity.** `src/zotero_layout_ui.ts:340–365,539–560`, `src/zotero_layout_core.ts:257–277`. A test note owned by `peer-B` with a matching `doc-fsrs` appeared under the default library's paper in both Notes and the expanded tree. Conversely, a new child note records only document ID and key. Passing that unscoped shape through `src/note_sources.ts:17–26,102–110` in Node attributed it to a second library's same ID even with a different key. Setting the original library ID prevented that link. Persist `citationLibraryId` for new child notes, apply the same owner check when indexing and opening, and verify the owner again inside the write lock. Test two libraries sharing an ID. Keep legacy notes available for explicit review.

4. **Minor — Enlarged labels still clip.** At 1024 × 750, 150%, compact dark graph paper, the new `button.dtl-tab-title` measured 158 of 175 pixels in both layouts. Classic's vertical Sort, Tags, AutoTags, Stage and Author showed 24 of 27 pixels. See `src/qiqqa_dock_layout.ts:170–173`, `src/styles/looseleaf_overlays.css:32–33`, `src/styles/qiqqa_classic.css:660–687`. Reserve room for the current tab or transfer the full-text tooltip to the truncated button, and scale the vertical tab width with the font. The Collections header and status bar now pass.

## Verification and limits

I ran 98 targeted Node checks, all passing, plus an isolated ownership probe. I exercised two disposable Chrome profiles against the supplied production snapshot. Home, Classic and the three-pane view passed the normal-scale accessibility checks. Both table geometry checks passed. At 1280 × 800, Pages retained focus and horizontal offset 386 through descending and ascending sorts. I traced the secondary order through the shared filtered rows, the queued note guard through the vault lock and the attachment guard after picker return. The new tests cover tie order and the delayed note case. The integration pass owns execution of those specs.

All network responses were local or intercepted, with no page errors. No live records, real clipboard, native picker, sync or full persona suite used.
