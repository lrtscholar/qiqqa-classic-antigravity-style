# Zotero parity whole-merge review · Round 4

Reviewed [PR 50](https://github.com/lrtscholar/qiqqa-classic-antigravity-style/pull/50) at `a1664db2aa008d2eb4f32aa991542cefe64055fe` against `release/v2.0` at `a65c043`.

| Category | Score |
|---|---:|
| A Correctness | 9.0 |
| B Parity | 9.1 |
| C Guardrails and security | 9.6 |
| D Data safety and sync | 9.3 |
| E UX and accessibility | 9.3 |
| F Code quality and tests | 9.5 |

**Verdict · Further fixes required.** Two majors and zero blockers.

1. **Major · Create Bibliography and Quick Copy can cite the wrong paper when selected records share a citekey.** `bibliography_dialog.ts:44` passes records without distinct render IDs, and `main_cite.ts:247–253` builds Quick Copy clusters from the shared keys. With two distinct selected records, a direct test of `csl_render.ts:102–124` returned two copies of the first bibliography entry and its citation. The desktop renderer has the same ambiguity at `crates/folio-citations/src/csl_engine.rs:575–588`. Reuse the document-based render IDs already used by Cite As You Write and test both bibliography entries and a grouped citation. Portable exports also need an explicit outcome when their chosen format requires unique keys.
2. **Major · The regular library view can hide older records from collections and title search.** `main_tab_library.ts:42–46` supplies the bootstrap records to both layouts. `qiqqa_library.ts:160–183` applies scope and filters to that list. Only eligible Everything queries add records from outside the page at `quick_search_ui.ts:59–69`. The 501-record engine regression at `engine_ingest_search.rs:314–315` confirms that the older record is absent from bootstrap. A collection whose members are all beyond the first 500 appears empty, and Title, Creator, Year search misses those records. Load the complete active library metadata or query each scope through the engine. Cover an older record in both a manual collection and metadata-only search.

All 54 focused Node 22 tests passed. The review verified the round 3 fixes for the connector’s destination lookup, exact editor picks and locator pairing, and manuscript scanning and tagging. It also checked generated citation-key lookup, sample tagging availability, and preservation of existing saved views.

Clippy flagged a clone in `tests_library.rs:596`. The frontend unit tests passed, then Chromium setup stopped because the runner could not locate font packages. [Exact-head CI](https://github.com/lrtscholar/qiqqa-classic-antigravity-style/actions/runs/48607931240)
