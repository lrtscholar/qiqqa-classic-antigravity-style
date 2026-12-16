# Journal Radar, independent Codex review, round 2

| Category | Score / 10 |
| --- | ---: |
| A Correctness | 8.2 |
| B Parity and lane promises | 9.0 |
| C Guardrails and security | 8.5 |
| D Data safety and sync | 8.8 |
| E UX and accessibility | 9.1 |
| F Code quality and tests | 9.2 |

**Fail. One blocker.** I reviewed `364e5bb` against `51ef470` and exercised the equivalent production frontend at `3b419df`. Paths are relative to `apps/desktop/src`. Findings 1–4 include inherited behavior in the integrated workflow.

1. **Blocker — Sync can freeze the application.** In `journal_radar.ts:30–34,66`, a 50-item OpenAlex batch can exhaust the citation key suffixes. With distinct DOIs, no author, one year and the same first significant title word, 27 records parsed. The 28th timed out in an isolated 300 ms test. Once the base and a–z are used, `n % 26` repeats forever on the UI thread. Use a growing numeric or alphabetic suffix and test 50 collisions for termination and uniqueness.

2. **Major — missing metadata becomes an A* ranking.** I intercepted one article per source with neither venue nor ISSN. Both cards displayed ABDC A* and both passed that tier filter. `journal_pool_state.ts:57–66,577–586` defaults unknown records to A* and management. Preserve missing values, show an unranked state and remove identical fallbacks in `journal_pool_export.ts:49,70` and `qiqqa_start_hub_cards.ts:487`.

3. **Major — Sync ignores a watched journal.** With “Searching within ISSN 0363-7425” visible, neither intercepted request included that ISSN. Reopening the identical scope as a saved view targeted it correctly. `journal_alerts_wiring.ts:60–66` overlooks the active preset and `withinIssns`, triggering the default batch in `journal_pool_sync.ts:126–150`. Resolve all active venue scopes first. Test single and multiple ISSNs against both requests.

4. **Major — device-local search text enters Vault data.** After I typed a term, waited and changed sort, the main journal record contained that term. Clearing search left it in `collectSuiteEntries`. `journal_pool_state.ts:278–283,344–367` serializes the hydrated query. `studio_vault_core.ts:59–62,165–176` excludes only the separate key. Keep transient text device-local across full writes and exclude it from backup and sync while preserving deliberately saved view definitions.

5. **Major — page reuse breaks keyboard navigation.** I filtered 40 records on page two down to exactly those last 20. The first card kept index 20. Enter stayed in search and J/K could not move between cards. `journal_results.ts:86–88,109–119` compares article references alone. Include the starting offset in reuse checks or renumber retained cards. Test Enter and J/K after narrowing.

6. **Major — another window can remove keyboard focus.** With a page-two article focused in A, typing a narrower query in B moved A’s focus to the document body. `journal_alerts.ts:101–111` calls the input-only update without the handoff at lines 77–98. Keep peer queries separate or capture and restore the DOI, next survivor or search field on remote updates.

7. **Major — saving a topic silently changes its meaning.** “management” matched 40 articles in search. “Topic or ISSN to watch” saved the first matching journal instead and returned zero. `journal_alerts_wiring.ts:75–85` accepts a partial title from `journal_pool_sync.ts:199–210`. Require an exact journal identifier or explicit journal selection. Default ordinary topic text to keywords.

8. **Minor — immediate reload drops a search.** Three immediate reloads or navigations lost “firms”. `journal_pool_state.ts:447–470` starts an asynchronous locked write during page exit. Keep a versioned device-local draft synchronously recoverable through reload. Discard it on an explicit preset change.

9. **Minor — Home inherits hidden filters.** With no stars, a previous Starred setting caused “All Downloaded” to show 0/10. Open Full Pool still showed zero. `qiqqa_start_hub_cards.ts:417–422` and `qiqqa_start_hub.ts:553–560` omit status, year and citation overrides. Reset unrepresented filters consistently or display them with a clear action.

**Verification.** All six round-one regression cases passed, including stale and concurrent writes, denied saves with retry, bounded rendering, Boolean preset scope, ordinary focus handoff and named controls. Node 22 passed 55/55 pinned tests. All 2,430 additional scan/index comparisons agreed with a reference matcher. Serial production Chrome passed 24/24 cases across Arthur and Marcus. The 48 measured input events took 0.3–2.8 ms at 1,200 and 3,000 articles, excluding paint. Twelve additional browser scenarios included a cross-page batch import and a delayed writer, both durable through reload. Local filtering and triage made no external requests. Explicit Sync and PDF responses were intercepted. I used disposable fixtures. Live services, native WebView, standalone RSS scheduling and full CI were outside this review.
