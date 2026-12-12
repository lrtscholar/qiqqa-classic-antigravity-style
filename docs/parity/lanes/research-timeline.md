# Evidence timeline

## What the user can do

Open **Evidence timeline** from Reading landscape or choose **Evidence → Timeline** in a project that already has an entry. Use publication years, decades or the UTC month you saved each entry. Filter by an exact claim, unassigned entries or source check. Arrow keys move around the table, Enter inspects a cell and Home and End move to the first and last visible columns. Inspect entries and Return to chart move focus between panes.

Pin A, then choose B. See entries from both groups, just one group or the subset referring to a shared source. Turn the comparison into an editable question, follow the page link, make a flashcard, add a task, save selected notes or open the selected records in Calc. CSV exports include the date basis, period, group and source availability alongside the passage and its interpretation.

## Counting and interpretation

- A circle encodes distinct document IDs by area. Its visible number and accessible name repeat the count. A dashed ring flags an entry still to check. The same source can play several roles. A role subtotal cannot be added to another to count independent studies.
- Only periods with entries appear. Dates are categories, so a larger calendar gap does not create empty columns. Unknown publication years and invalid or ambiguous saved times have a separate bucket. An unavailable record remains identifiable. A saved date is never substituted for publication.
- Overlapping groups merge identical entry IDs once. Two passages from the same paper remain two entries. These counts characterize a researcher's notes. They cannot establish study quality, an effect or its direction.
- Each window remembers filters, pins, coordinates and paging for the 64 most recently opened library and project pairs. Returning to a chart recomputes the selection from the latest entries. A vanished selection stays empty. Comparing A and B always uses both groups, even when the list is showing only B.

[3ie's evidence gap map guide](https://3ieimpact.org/sites/default/files/2023-07/Governance-Technical-EGM-Report-Online-appendix-B.pdf#page=1) motivated volume marks with a route to the underlying records. [Cochrane's discussion of synthesis](https://www.cochrane.org/authors/handbooks-and-manuals/handbook/current/chapter-12) informed the limits on interpreting counts. [SWiM](https://www.bmj.com/content/368/bmj.l6890) informed the explicit grouping labels. This independent implementation uses no external code, services, sample findings or extra dependencies.

## Round 1 repairs

The gap matrix has no dedicated timeline row. The source-link expectations in [the reader section](../../zotero/GAP_MATRIX.md#5-reader) and the six [round 1 findings](judge-research-timeline-r1.md) guide this work.

1. **Done. Circle area.** Every mark in a chart uses the same square viewport. Narrow layouts scale all marks together. The largest circle leaves space for a distinct dashed ring.
2. **Done. Queued notes and cards.** `research_shared.ts` snapshots source versions when an evidence selection appears. The originating view, active project and source versions must still match inside the destination lock. `main_research.ts` awaits Notes and cards, and `knowledge_productivity_suites.ts` passes the card verifier into the existing Knowledge lock. A second press while a write is pending cannot schedule another copy.
3. **Done. Task and comparison editors.** `research_dialogs.ts` and `qiqqa_start_hub_state.ts` check the selection in the Home write. `research_ideas.ts`, `research_studio.ts` and `research_store_lock.ts` run the same check around the project save. If evidence disappears or an imported source changes, the editor retains the user's text and shows the conflict.
4. **Done. Missing records.** `research_evidence.ts` explicitly offers an unlinked idea when the paper is unavailable. The editor explains the missing link and saves no unavailable document ID. A linked comparison still requires both groups' papers.
5. **Done. Project switching.** The chart remembers independent window-local coordinates with a bounded history. It retains no paper records or computed rows in that history.
6. **Done. Editable comparison.** The suggested question opens inside the idea field. Editing it preserves separate A and B labels, grouping, claim, source-check filters and distinct paper IDs with the idea.

## Files and verification

- `research_timeline_core.ts`, `research_timeline.ts` and `styles/research_timeline.css` implement the calculations and interface. `research_evidence.ts` supplies the same cards, actions and provenance as the evidence list. The dashboard entry point lives in `research_charts.ts`. The shared navigation, icon and bundle registries are updated.
- The original four cases in `research_timeline.spec.ts` passed across all ten Chrome profiles before round 1. The timeline tests use disposable profiles and fixtures, including an in-memory BibTeX import.
- For these repairs, the TypeScript check and production Vite build passed. All 55 shipped npm packages passed the license check. An initial serial Node 22 run passed all 1,298 tests. After the last layout and prompt edits, a repeat during Chrome checks passed 1,297, with a timeout in the unrelated journal idle-index benchmark. All five tests in `journal_pool_perf.test.ts` passed in isolation. All 63 focused tests in `research_timeline.test.ts`, `research_studio.test.ts`, `focus_destinations.test.ts` and `knowledge_legacy_bridge.test.ts` also passed.
- The final production preview passed all 16 timeline cases in both Mateo and Arthur, 32 Chrome checks. Two additional Mateo cases in `research_guide_handoffs.spec.ts` passed. Tests exercised rendered areas at 320, 375 and 1,440 CSS pixels with both spacing settings, keyboard navigation, overlapping groups, reentry, missing records, CSV, duplicate clicks, queued writes, evidence removal in a second window and changes to imported metadata in IndexedDB.
- Related map repair `6ca6c03` keeps short hyphenated topic labels on one line. Full labels remain accessible by name, tooltip and table. Both `research_topics.spec.ts` cases passed in all ten local Chrome profiles after a prior GitHub run reported a wrapped label for Arthur.
- Native WebViews, screen readers and handoff to a physical installation of another office suite remain unverified here. Independent review of the repairs is pending.
