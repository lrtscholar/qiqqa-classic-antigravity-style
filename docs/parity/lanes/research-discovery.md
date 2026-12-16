# Research Studio · Across disciplines

Open **Research Studio → Across disciplines** or press **Ctrl+K** and type **Across disciplines**. The workspace opens a local guide. The project controls the notebook and search trail. Classic Home and the default theme are unchanged.

## A first visit

1. Choose **Surprise me** without entering a topic. It favors unread entries in this session, fields outside the social sciences, and leads outside the project’s recorded coverage. The preference uses OpenAlex fields as a rough guide to distance.
2. Read the disciplinary explanation, example and source locator. Open the interpretation separately to consider a management use and its limits.
3. In **Concepts**, choose **Slack**. Compare resource availability, room under a constraint and water near a tidal reversal. In **Transfers**, read the case against treating a pause as evidence of spare capacity.
4. Try **Analogies** and search for *missing data*. Compare gaps in surviving layers with omissions in parallel manuscripts. Each side links to its native account.
5. Choose **Add to notebook** to adapt the entry. Check the original source, supply a locator and record your own reading. Changing the source or meaning clears the check. The two most recently selected entries can be read side by side.
6. Choose **Field index** to go beyond the guide. A field bar narrows the topics. Choosing a topic prepares editable search terms. A subfield without topics can be searched by name.
7. In **Sources**, search the active library or project, then follow the record into Reader. Public lookup is separate. **Record search** saves the query, coverage and next step, and **Trail** offers five further searches. Reopening a past query never sends it.
8. **Export Markdown** includes all notebook sections and the search trail. Review your notes and references before sharing the file.

## Scope and evidence

| Area | Implementation | How to check |
| --- | --- | --- |
| Disciplines and field rotation | `discovery_catalog.json`, `discovery_core.ts`, `discovery_sheets.ts` | 26 fields, 252 subfields and 4,516 topics. IDs and labels match the supplied 12 December 2026 OpenAlex snapshot. The two subfields without topics are retained. |
| Concepts, shared words and procedures | `discovery_guide.json` | 15 concepts, 10 practices and 6 words with 3 disciplinary accounts each. The source buttons include locators. Examples are illustrations. |
| Assumptions, analogies and transfers | `discovery_core.ts`, `discovery_sheets.ts` | 20 paired comparisons and five editorial assessments with management references. The ranking reflects conceptual value, source support and fit. It is not a novelty measure. |
| Library and public search | `discovery_sources.ts`, `research_discovery.ts` | Local metadata, abstracts and matching project excerpts exclude sample records. Public lookups request up to 20 records per service, merge exact DOIs, and show unavailable providers separately. Automatic excerpts are leads. |
| Notebook and trail | `discovery_records.ts`, `discovery_notebook.ts`, `research_project.ts` | Optional project field, existing write lock, linked document checks and conflict detection. Older projects need no migration. The notebook stores reference snapshots, not full papers. |
| Navigation and appearance | `research_studio.ts`, `main_palette.ts`, `styles/research_discovery.css`, `vite.config.ts` | Studio navigation, command palette and a lazy chunk. No new package or build-time network request. |

The [OpenAlex topic hierarchy](https://help.openalex.org/data/topics/) supplies the field index. The supplied classification labels and IDs are CC0 data. The source summaries, prompts and comparisons are original. Field assignments for historical and professional traditions are editorial. The guide includes links to primary texts, scholarship, technical definitions and professional guidance. Abstract-only readings are identified in their locators. Interpretations and illustrative cases are separate from quotations or source verification.

Search coverage is bounded. The guide is curated, and the index is a set of places to look. Public queries use the app’s scholarly API settings. The Google Scholar action opens a search, and Scholar Labs uses a question the reader can copy and paste. The app does not scrape account results, submit private notes automatically or infer that an empty search proves novelty.

## Checks on 16 December 2026

- TypeScript, Vite, 1,555 frontend unit tests and the permissive license check passed. The six focused tests are in `tests/unit/discovery.test.ts`.
- `e2e/discovery.spec.ts` passed both workflows on all ten Playwright personas after spacing fixes. The tests exercise the six modes, source check, saved state after reload, empty subfields, search trail, explicit network boundary and stale result handling.
- A separate browser smoke test used the public term *Malmquist bias*. OpenAlex and Crossref each returned 20 records. DOI matching left 28 leads. No personal library records or account data were used.
- The [independent review](research-discovery-review.md) passed on its second round. This assessment covers the discovery workspace.
