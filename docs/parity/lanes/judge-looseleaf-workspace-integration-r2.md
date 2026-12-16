# Independent follow-up on the Windows development preview

| Category | /10 | Evidence |
| --- | ---: | --- |
| A Correctness | 9.6 | All four reported cases are fixed. A separate Ask drawer limitation remains. |
| B Workflow parity | 9.6 | Late papers become searchable and reachable from mounted Notes graphs. |
| C Guardrails and security | 9.8 | Library, request and connected-pane checks remain in place. No new dependency, network path or persistent key. |
| D Data safety and sync | 9.7 | Pins reach the save handler. Word checks the catalog before and after file selection. Imports report the saved key. |
| E UX and accessibility | 9.6 | The graph restores the link query, focus and selection, and preserves a neighboring draft. |
| F Code quality and tests | 9.7 | Shared matching logic, delayed-catalog regressions and targeted checks. The longest changed source has 976 lines. |

**Pass at `3b81ec43a221977852b8ef9e0f3dc37ef11366ac` against `a5497fb1`.** The four original findings are resolved in the Windows development preview. No open blockers or majors. One related minor is described below. This review makes no release decision. Frontend paths start at `apps/desktop/src/`.

## Findings

1. **Minor, pre-existing — Library’s separate Ask drawer needs another click after an index failure.** I ran Ask for “archived” before a matching abstract arrived, with the index unavailable. After catalog completion, one qualifying abstract existed and the drawer still had zero. Repeating Ask showed it. `main_doc_detail.ts:184–193` saves only excerpts for this drawer. `main_native.ts:145–150` refreshes the Search sheet, and `main_tab_library.ts:93–94` only filters the earlier drawer results. Record when Ask fell back to the catalog. Recompute an open fallback answer for the same library and submitted query on completion. Keep indexed answers and page numbers intact.

## Previous findings

2. **Major, resolved — Mounted Notes graph.** `main_native.ts:185–205,212–230` validates the load and informs mounted panes. `main_workspace.ts:208–224,236–239` updates the same-library document reference before signaling the graph. `knowledge_obsidian_wiring.ts:881–929,950–974` rebuilds just the graph in this path and wires the replacement. In a 501-record probe, the late source appeared in both representations. The focused list query and selection survived. The old handler ignored clicks and pins. The new one opened the intended record and sent the pin to persistence. A removed record's reassigned key did not redirect the link. The browser regression at `../e2e/looseleaf_note_graph.spec.ts:28–52` also checks stored coordinates and Reader navigation.

3. **Minor, resolved — Search sheet.** `quick_search_core.ts:70–92`, `main_doc_detail.ts:195–207` and `main_native.ts:145–150` use the same scoring function for the first fallback and the completed catalog. A quoted phrase recovered the new paper and abstract while retaining the next draft. Indexed page locations survived, and stale queries, switched libraries and foreign catalog rows could not replace the results. See `../e2e/looseleaf_search.spec.ts:105–127`.

4. **Minor, resolved — DOCX.** `main_publish_view.ts:320–342` rejects loading and failed catalogs before opening the file picker and checks again after both dialogs. Across seven simulated cases, only the ready catalog reached formatting. The new regression at `../tests/unit/publisher.test.ts:125–133` checks that both initial refusal cases issue zero commands.

5. **Minor, resolved — Crossref confirmation.** `main_journal_import.ts:59–85,98–100,145–151` uses the returned native key. The undated Smith example showed `@smith2026reading` and still marked the year missing. A changed suffix, a null key and the browser's saved `@smithreading` also behaved correctly.

## Verification

I ran 46 focused tests on Node 22.24.0. All passed. I also exercised the changed functions in memory with simulated DOM, storage and native boundaries. The diff whitespace check passed. Integration reported 9/9 browser cases across three personas. I did not launch a browser, compile the app, run native dialogs or modify repository files.
