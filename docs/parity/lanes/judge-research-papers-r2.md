# Research Studio Papers · Independent review, round 2

| Category | Score / 10 |
| --- | ---: |
| A Correctness | 8.8 |
| B Lane promises | 9.1 |
| C Guardrails and security | 9.2 |
| D Data safety and sync | 8.1 |
| E Usability and accessibility | 9.6 |
| F Code quality and tests | 9.5 |

**Fail. Two blockers remain in the shared catalog paths.** I reviewed `2f4a6fe`, including `430f72c`, the pending browser tests and the rebuild with catalog identity preservation and serialized project writes. Source paths below are relative to `apps/desktop/src/`. Browser probes used disposable profiles and generated records. Desktop probes used a simulated Tauri bridge.

1. **Blocker — A native bundle contaminates the active library.** In the desktop simulation I opened Library → Copy Another Library → Open / Mount Bundle Library and selected an archive for B. Papers still named A in the footer, showed both catalogs and let me save B’s `outsider-b` into A’s project. I verified the stored project JSON. The native branch creates a nominal read-only library, then appends its records to the active document array and assigns the archive’s annotations over live entries with matching IDs (`main_bundles.ts:167–184`). The shell supplies that array to Papers (`main_research.ts:210–214`), so the membership check accepts the foreign ID (`research_studio.ts:125,239–241`). Keep the archive and its annotations in a separate read-only viewer. Test a distinct ID and an annotation ID collision, including verification that neither changes the active library or project.

2. **Blocker — An unrelated browser import silently erases another tab’s saved tag.** Tab B imported a BibTeX reference. Tab A opened Papers. B saved a tag through the classic Library. A received the broadcast, yet Papers could not find the new tag. I verified IndexedDB held both `imported` and `cross-tab-tag`. After A imported a different BibTeX record, only `imported` remained on the original, including after reload. The existing browser store ignores refreshed records with known IDs (`browser_library_store.ts:94–99`, `browser_library.ts:122–139`). A later save rewrites every record from that stale snapshot (`browser_library.ts:270–274`, `browser_library_store.ts:128–137`). Refresh unchanged local records from storage, save only changed rows and detect concurrent edits to the same record within the write transaction. Repeat this test across two tabs. Project membership changes alone did not erase the tag.

## Round 1 verification

- Normal browser switching passed. I created a second, initially empty library, added a different paper, then returned to the first library and verified both project memberships. The rebuilt broadcast handler also fixed the earlier false rejection of a membership change after another tab saved a tag (`browser_library.ts:131–139`).
- I forced a native catalog read failure, retried, saw 501 entries, added the oldest paper and compared it with the newest. The complete read uses a single SQLite snapshot (`crates/folio-app/src/engine_desktop_docs.rs:103–130` at repository root).
- Separate answer and source captures, selection rejection and chapter labels are covered by `research_papers_detail.ts:80–107`, `research_papers.ts:109–122,384–391` and `../e2e/research_papers.spec.ts:131–201`. The Reader waits for real chapters before rendering (`main_tab_reader.ts:22–41`). I inspected the new cold-retry case at `../e2e/browser_build.spec.ts:900–921`. I did not run a native executable.
- I created two references through the manual entry dialog. Comparison matched “Ada Lovelace” and “Lovelace, Ada” correctly. All 15 Papers unit tests passed. The new explorer spec covers keyboard removal, failed saves, narrow layouts and comparison restoration (`../e2e/research_papers.spec.ts:25–129`).

