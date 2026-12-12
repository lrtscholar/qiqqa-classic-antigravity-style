# Evidence timeline

## What the user can do

Open **Evidence timeline** from Reading landscape or choose **Evidence → Timeline** in a project that already has an entry. Use publication years, decades or the UTC month you saved each entry. Filter by an exact claim, unassigned entries or source check. Arrow keys move around the table, Enter inspects a cell and Home and End move to the first and last visible columns. Inspect entries and Return to chart move focus between panes.

Pin A, then choose B. See entries from both groups, just one group or the subset referring to a shared source. Turn the comparison into an editable question, follow the page link, make a flashcard, add a task, save selected notes or open the selected records in Calc. CSV exports include the date basis, period, group and source availability alongside the passage and its interpretation.

## Counting and interpretation

- A circle encodes distinct document IDs by area. Its visible number and accessible name repeat the count. A dashed ring flags an entry still to check. The same source can play several roles. A role subtotal cannot be added to another to count independent studies.
- Only periods with entries appear. Dates are categories, so a larger calendar gap does not create empty columns. Unknown publication years and invalid or ambiguous saved times have a separate bucket. An unavailable record remains identifiable. A saved date is never substituted for publication.
- Overlapping groups merge identical entry IDs once. Two passages from the same paper remain two entries. These counts characterize a researcher's notes. They cannot establish study quality, an effect or its direction.
- The view remembers coordinates in this window. The saved project supplies the entries each time. A vanished selection stays empty. A stale project or changed source blocks a bulk handoff. The action for exploring a difference always refers to A and B together.

[3ie's evidence gap map guide](https://3ieimpact.org/sites/default/files/2023-07/Governance-Technical-EGM-Report-Online-appendix-B.pdf#page=1) motivated volume marks with a route to the underlying records. [Cochrane's discussion of synthesis](https://www.cochrane.org/authors/handbooks-and-manuals/handbook/current/chapter-12) informed the limits on interpreting counts. [SWiM](https://www.bmj.com/content/368/bmj.l6890) informed the explicit grouping labels. This independent implementation uses no external code, services, sample findings or extra dependencies.

## Files and verification

- `research_timeline_core.ts`, `research_timeline.ts` and `styles/research_timeline.css` implement the calculations and interface. `research_evidence.ts` supplies the same cards, actions and provenance as the evidence list. The dashboard entry point lives in `research_charts.ts`. The shared navigation, icon and bundle registries are updated.
- Six Node 22 unit tests in `research_timeline.test.ts` passed. The production build passed. The four cases in `research_timeline.spec.ts` passed across all ten Chrome profiles, 40 checks including keyboard navigation, overlap, comparison, task preparation, empty results, Notes, CSV, an interrupted export and a 375-pixel viewport. All tests used disposable sample data.
- Related map repair `6ca6c03` keeps short hyphenated topic labels on one line. Full labels remain accessible by name, tooltip and table. Both `research_topics.spec.ts` cases passed in all ten local Chrome profiles after a prior GitHub run reported a wrapped label for Arthur.
- Native WebViews, screen readers and handoff to a physical installation of another office suite remain unverified here. Independent review is pending.
