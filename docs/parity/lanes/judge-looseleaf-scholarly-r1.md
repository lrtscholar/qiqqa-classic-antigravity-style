# Scholarly Web Browser review, round 1

| Category | Score |
| --- | ---: |
| A Correctness | 9.0 |
| B Parity with the lane ledger | 9.4 |
| C Guardrails and security | 9.5 |
| D Data safety and sync | 9.6 |
| E UX and accessibility | 9.1 |
| F Code quality and tests | 9.6 |

**Needs revision.** The pass bar is 9.5 in every category. No blockers, one major and two minor findings. Paths under `src/` and `tests/` are relative to `apps/desktop/`.

1. **Major — Print includes unrelated panes.** `src/qiqqa_web_browser.ts:360` prints the whole window. `src/styles/looseleaf_scholarly.css:253–257` hides controls inside the sheet only. The dock mounts the other visible panes in that document at `src/qiqqa_dock_layout.ts:603–616`, including any adjacent Reader or notes. Their content stays in the print layout. The fixed heights and clipping in `src/styles/studio.css:117–124` and `src/styles/qiqqa_classic.css:133–145,171–194,385–393` also constrain long results. Print a temporary results-only element as in `src/cite_output.ts:47–64`, hide its siblings, let the page grow, and clean up on completion. Verify a multi-page result set beside a Reader with unrelated text. The test at `tests/unit/looseleaf_scholarly.test.ts:127–129` checks only that print was called.

2. **Minor — A repeated Reader command can retain an unrelated address.** Look up a word with Dictionary, edit Web address, return to Reader and look up the same word again. `src/main_tab_reader.ts:147–150` sets the provider and query. Both are unchanged, so `src/qiqqa_web_browser.ts:68–74,284–289` keeps the custom URL. The preview accurately says “Custom address,” but the commanded lookup is missing until reset. Invalidate `generatedAddress` on explicit Reader commands and test that identical lookups reset it while ordinary shell redraws preserve edits.

3. **Minor — The displayed citation key is provisional.** `src/qiqqa_web_browser.ts:106` presents an unqualified key. For undated records `src/crossref_core.ts:56–70` omits the year. The existing desktop importer at `src/main_journal_import.ts:63–83` passes raw BibTeX and `crates/folio-app/src/engine_desktop_docs.rs:975–990` derives a separate document key with 2026 for missing years. The stored year itself remains empty. Omit the provisional key from the results or label it as a suggestion. The native key algorithm predates this lane.

## Scope and checks

Reviewed `e53d601b` against `docs/parity/lanes/looseleaf-scholarly.md:3–10`. It claims no new Zotero matrix rows. The search request and import checks at `src/qiqqa_web_browser.ts:294–358` reject stale responses and detached buttons. The shared lookup path at `src/main_workspace.ts:347–355` and `src/main_actions.ts:261–271` opens identifier review. No new dependencies or persistent preferences.

All 13 checks passed on Node 22.24.0 across `looseleaf_scholarly`, `inline_style`, `open_external` and `scholarly_fetch_route`. This was a source review with local unit tests. Build, browser, native printing, live provider, proxy and library-write checks were outside this pass.
