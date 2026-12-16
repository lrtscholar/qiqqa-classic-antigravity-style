# Research Studio Papers · Independent review, round 1

| Category | Score / 10 |
| --- | ---: |
| A Correctness | 8.2 |
| B Lane promises | 8.5 |
| C Guardrails and security | 9.2 |
| D Data safety and sync | 8.2 |
| E Usability and accessibility | 9.1 |
| F Code quality and tests | 9.0 |

**Fail.** One blocker remains. Each category must reach 9.5. I reviewed the integrated checkout for lane 4f14b12, including shared shell changes. TypeScript paths below are relative to `apps/desktop/src/`.

1. **Blocker — The shell can supply one library's papers to another library's project.** Browser creation and switching change the active ID while keeping the same document array (`main_actions.ts:64–74`, `main_tab_start.ts:57–62`). `main_research.ts:157–165` pairs that ID with the old catalog. The membership check in `research_studio.ts:107,211–213` therefore accepts library A's records in B. Native hydration publishes the ID before an await and skips clearing an empty result on an untargeted refresh (`main_native.ts:26–67`). Deleting the last record takes exactly that path (`main_tab_library.ts:209–214`). Persist browser catalog ownership, publish ID and documents together, discard superseded loads, clear empty results and reject mismatched writes. Test switching, failed loads and last-record deletion.

2. **Major — Native search and comparison silently stop at 500 papers.** `crates/folio-app/src/engine_desktop_docs.rs:23–37` reads one page. `crates/folio-store/src/documents.rs:338–341,385–399` clamps it to 500, newest first. `main_native.ts:53–55` and `research_papers.ts:136,192–196` only index that page. An older project paper can disappear from discovery and comparison while still present in storage. Follow both keyset cursors through the full catalog, then verify a record beyond 500 through the native path.

3. **Major — Selecting the saved quote can capture a model answer instead.** `research_papers_detail.ts:80–95` renders both texts with the same passage class, registering only the answer. `research_papers.ts:110–115,305–309,369–372` checks just the first paragraph and falls back to the answer. A Node rendering probe confirmed two passages and one registered paraphrase. Give the quote its own capture action, preserve its page and source kind, and test selecting a substring in each paragraph.

4. **Major — A cold native EPUB jump loses the requested chapter.** `main_shell_actions.ts:311–320` renders before fetching details. `main_tab_reader.ts:16–21` initializes the requested chapter, then `qiqqa_reader.ts:112–131` clamps it to the one fallback chapter. `main_doc_detail.ts:21–23,57` installs chapters without restoring the target. Retain the requested chapter until real chapters arrive, label EPUB links as chapters and test jumping directly to chapter 3 after startup.

5. **Major — Manual author lists can generate fictitious matches.** `main_actions.ts:110,122–123` replaces semicolons with commas. `main_journal_import.ts:67,89` persists that string. `citation_format.ts:32–41` and `research_papers_core.ts:43–46` treat two authors as one inverted name. A Node probe produced “Charles Babbage Ada Lovelace” and missed a match to Ada Lovelace. Preserve individual name delimiters at creation. Test both natural and inverted names through the import path.

6. **Minor — Commit reproducible interaction coverage.** `../tests/unit/research_papers.test.ts:196–247` exercises detail markup. No checked-in test mounts the controller. Cover keyboard focus after removals, failed saves, comparison restoration and quote selection against the integrated shell.

All 13 Papers unit tests passed. A separate in-memory storage probe confirmed project isolation with correctly supplied catalogs, stale-write refusal, failed-save handling and retained evidence after paper removal. The ranking weights, anchor exclusion, placeholder filtering, synthetic page suppression, escaped markup and local-only operations check out. I inspected styles and handlers without running browser or native UI tests.
