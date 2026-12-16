# Scholarly Web Browser review, round 2

| Category | Score |
| --- | ---: |
| A Correctness | 9.7 |
| B Parity with the lane ledger | 9.7 |
| C Guardrails and security | 9.8 |
| D Data safety and sync | 9.6 |
| E UX and accessibility | 9.6 |
| F Code quality and tests | 9.8 |

**Pass.** Every category meets the 9.5 threshold. No open blockers, major findings or minor findings. Paths below are relative to `apps/desktop/`.

## Findings from round 1

1. **Major, resolved — Printing adjacent panes.** `src/qiqqa_web_browser.ts:106–151,336–371,406–410` builds a temporary section from the current query summary and displayed records. The action checks the live query and request identity. The section excludes toolbar controls, browser addresses and surrounding panes. `src/styles/looseleaf_scholarly.css:253–285` hides other body children and removes fixed page heights and overflow limits for the explicit print action. Tests at `tests/unit/looseleaf_scholarly.test.ts:291–347` cover escaping, private content exclusion, stale requests, detached buttons and cleanup on success, error or missing completion event.

2. **Minor, resolved — Repeated Reader lookups.** `src/main_tab_reader.ts:148–151` calls `startReaderWebLookup` for each Reader command. `src/qiqqa_web_browser.ts:57–63,76–83` discards the generated address for that command, so repeating the same lookup restores its provider while an ordinary redraw retains edits. The regression at `tests/unit/looseleaf_scholarly.test.ts:270–289` confirms the exact Wiktionary URL and absence of automatic requests.

3. **Minor, resolved — Provisional citation key.** Both screen and print renderers share the source fields at `src/qiqqa_web_browser.ts:106–123`. They omit the candidate key and any missing year. The import handler still passes the selected record at `src/qiqqa_web_browser.ts:372–379`. The regression at `tests/unit/looseleaf_scholarly.test.ts:291–326` checks the displayed metadata and imported object. The existing native key generator is unchanged.

## Scope and checks

I reviewed commit `503091fb` and the resulting scholarly web interface against `docs/parity/lanes/looseleaf-scholarly.md`. The lane claims no new Zotero matrix rows. The shared scholarly request, external opening, identifier review and import paths remain in use. No new storage, sync format or dependency was introduced.

All **18 of 18** checks passed serially on Node 22.24.0 across `looseleaf_scholarly`, `inline_style`, `open_external`, `scholarly_fetch_route` and `vite_layers`. I read the offline browser scenarios at `e2e/looseleaf_scholarly.spec.ts:12–105`. Integration owns running them. This pass did not exercise the native print dialog, live providers, institutional proxy or library writes.
