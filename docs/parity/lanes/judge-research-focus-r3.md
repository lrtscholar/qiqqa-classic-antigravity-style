# Independent Research Focus review, round 3

| Category | Score / 10 |
| --- | ---: |
| A Correctness | 9.2 |
| B Lane promises | 9.6 |
| C Guardrails and security | 9.8 |
| D Data safety and sync | 8.5 |
| E UX and accessibility | 9.2 |
| F Code quality and tests | 9.4 |

**Fail. One blocker and one major finding.** I reviewed the integrated Windows checkout at `dd5f768`, including `32b9b27`, against the Research Focus ledger. Paths below are relative to `apps/desktop`.

1. **Blocker — a stale sprint goal silently overwrites another window’s saved edit.** At `src/focus_panel.ts:116–137,365–368,390–393`, the active input keeps its text during a storage event. A failed draft also takes precedence after blur. At `src/focus_productivity.ts:121–125`, the writer checks availability without comparing the editor’s original text. In two fresh Chrome pages with Web Locks, A entered “Original goal A” and kept the field focused. B saved “Different goal B”. A still showed its original text. I appended one exclamation mark in A. Reloading B showed only “Original goal A!” with no conflict or recovery option. I reproduced this again with a denied save in A, blur, a successful edit in B, then following A’s instruction to edit the draft after storage recovered. Retain the goal’s base across edits, redraws and retries. Compare it inside a shared write lock and offer an explicit choice when the saved goal changed. Test both sequences, including a change during conflict resolution.

2. **Major — Quick Capture claims success and awards points when destination writes fail.** The revised modal retains unconditional success messages at `src/quick_capture.ts:176–195`. The shell ignores the Home save result and starts the asynchronous knowledge write without awaiting it at `src/main_feature_atlas.ts:152–185`. The vault writer drops the save result at `src/knowledge_actions.ts:415`. I blocked only `folio_home_hub_v10` and clicked Add. The status bar said the task was added and activity rose by one. I then restored Home writes, blocked only `folio_knowledge_suites_v1` with the module loaded, and clicked Send. The modal closed, the status bar said the note was appended, and activity rose by two. Reload confirmed no Home task, no fleeting note and three recorded points. The scratchpad copy survived. Propagate and await durable save results. Award points and show success only for confirmed writes. Keep the draft open on failure and distinguish partial board saves so a retry cannot duplicate work. Add tests for denied writes to each destination.

**Earlier findings and evidence.** The previous scratchpad conflict, history versus preferences, unavailable legacy data and stale weekly chart findings have concrete fixes. I traced the Home, dashboard, project and shell paths, reviewed the earlier storage, audio and Vault safeguards and ran 70 passing Node 22 tests across `focus_clock`, `local_store`, `studio_vault_core`, `home_v2`, `qiqqa_start_format` and `vite_layers`. My browser evidence comes from isolated offline Playwright probes on the parent’s production preview. The builder separately reported 164 targeted checks, 70 Focus Playwright checks across ten personas and eight Home checks. I did not build, run the full browser suite, test native WebViews or assess physical audio output.
