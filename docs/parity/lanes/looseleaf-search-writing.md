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

## Preview boundaries

Use a test library in a single preview window. Earlier ambiguous Markdown snapshots stay untouched. Verify their source before citing. Publisher keeps the draft in memory for this session. Save a copy before closing. Citations inserted with its picker have an associated paper ID. Manually typed keys resolve against the current library. The native print dialog, a live institutional proxy and third-party word processors still need hands-on verification.
