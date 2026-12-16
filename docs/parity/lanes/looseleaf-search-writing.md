# Looseleaf desktop preview · search, writing and linked notes

The default paper treatment now covers Library search, the scholarly browser, Publisher and the Notes graph. These tools use the shared paper, ink, selection, density and night settings. Existing custom palettes and Classic remain available. In Home, use Ctrl+K to open the scholarly browser or Write and publish. The search field above Home uses the active library.

| Area | Changes and tests | Review |
| --- | --- | --- |
| [Library search](looseleaf-search.md) | Scoped hybrid retrieval, live document filtering, page links, catalog progress, keyboard activation and a separate Home query. | [Initial](judge-looseleaf-search-r1.md) · [Follow-up](judge-looseleaf-search-r2.md) |
| [Scholarly browser](looseleaf-scholarly.md) | Explicit provider actions, address reset on Reader lookup and an isolated printable list of Crossref results. | [Initial](judge-looseleaf-scholarly-r1.md) · [Follow-up](judge-looseleaf-scholarly-r2.md) |
| [Publisher](looseleaf-publisher.md) | Paper preview, draft and compiled output, editable Word references, picker ownership, current-document checks and DOCX section order. | [Initial](judge-looseleaf-publisher-r1.md) · [Second](judge-looseleaf-publisher-r2.md) · [Final](judge-looseleaf-publisher-r3.md) |
| [Notes source identity](research-note-sources.md) | Preserve literal examples, math and markup in new notes. Resolve the linked paper by library and document ID. | [Initial](judge-integration-ec59af0.md) · [Follow-up](judge-research-note-sources-r2.md) |
| [Notes graph](looseleaf-note-graph.md) | Map and searchable list share endpoints. Preserve the filter across empty results and reconcile overlapping pin and filter changes. | [Initial](judge-looseleaf-note-graph-r1.md) · [Follow-up](judge-looseleaf-note-graph-r2.md) |

## Local integration checks

- In the integrated Windows workspace, the Rust library suites for folio-app, folio-search, folio-store and folio-publish passed 178 tests. The search regression at `5460667` includes 52 foreign chunks, 40 deleted chunks, both retrieval paths and a page-nine passage. Workspace formatting and the Tauri publishing command's formatting passed.
- Fifteen Chromium tests for the graph and scholarly browser passed across Mateo, Samira and Arthur. The checks include a repeated dictionary request and print media with a Reader open beside the results. No data was sent to a live provider or a printer.
- Twelve Chromium tests for search and Publisher passed across Mateo and Arthur. The tests include an actual downloaded Word package, a simulated native compilation, a slow catalog, out-of-order responses, an unknown document and an immediate Ask. The additional loading hint at `7e5a137` distinguishes verification from an empty result.
- The integrated Node run passed all 1,544 tests. All 55 shipped npm dependencies passed the license check. The four CI shards list 7,120 distinct tests across ten personas. Listing verifies coverage only. See GitHub Actions for pass and failure results.

## Final integration checks

The [first integration review](judge-looseleaf-workspace-integration.md) found four issues when the desktop catalog or journal metadata arrived late. [Independent verification](judge-looseleaf-workspace-integration-r2.md) covered the fixes at `3b81ec43`. A mounted Notes graph reconnects to late papers and keeps its filter and pins without replacing a neighboring draft. Fallback search scores the completed catalog with the submitted query and preserves the next draft. Publisher waits for the full bibliography before formatting a Word copy. Journal import reports the citation key actually saved.

All 1,545 frontend unit tests passed. Nine Chromium checks across Mateo, Samira and Arthur passed for a delayed Notes graph, failed-index fallback and an underlined passage sent to Matrix and a literature note. The final four-way test listing includes 7,140 unique cases across ten personas. See the PR checks for execution results.

## Ask and Notes follow-up

A full-width Notes graph in the Windows preview walkthrough showed an unnecessary suggestion for an existing citation and a clipped Link button. A separate check found that Library’s Ask drawer could miss an abstract when the full-text index failed during startup. [Initial review](judge-looseleaf-ask-links-r1.md), [follow-up review](judge-looseleaf-ask-links-r2.md) and [final verification](judge-looseleaf-ask-links-r3.md) cover the repairs through `14b415b`.

- Ask tracks the library and submitted question while the full catalog loads. It rescans abstracts only for a fallback answer. An indexed answer retains its page location. Typing invalidates an earlier request immediately, before the list refreshes.
- The Notes inspector wraps long text beside the Link button. Generated links use an exact note ID when a title is ambiguous or contains Markdown syntax. Link skips protected source text, existing citations, TeX groups, block references and math. Existing notes remain unchanged.
- Across four personas, 32 targeted browser checks passed for editing, late results, indexed page links and note navigation. A further 16 checks passed on the final markup fixes, including literal prices, underlining in Reader and the Link action. The follow-up build passed 1,548 unit tests, TypeScript, the production build and license checks for all 55 shipped npm packages. The four-way CI listing covered 7,180 distinct cases across ten personas.

## Preview boundaries

Use a test library in a single preview window. Earlier ambiguous Markdown snapshots stay untouched. Verify their source before citing. Publisher keeps the draft in memory for this session. Save a copy before closing. Citations inserted with its picker have an associated paper ID. Manually typed keys resolve against the current library. The native print dialog, a live institutional proxy and third-party word processors still need hands-on verification.
