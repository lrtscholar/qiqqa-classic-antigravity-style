# Independent Research Focus review, round 4

| Category | Score / 10 |
| --- | ---: |
| A Correctness | 9.0 |
| B Lane promises | 9.5 |
| C Guardrails and security | 9.8 |
| D Data safety and sync | 8.0 |
| E UX and accessibility | 9.2 |
| F Code quality and tests | 9.3 |

**Fail. Two blockers, three major findings and two minor findings.** Reviewed `faa28ea` against the Focus ledger. Paths are relative to `apps/desktop`.

1. **Blocker — concurrent captures silently lose confirmed notes.** `src/knowledge_actions.ts:338,440` inserts into the suite cached by `src/knowledge_state.ts:11–12,74–90`. Two windows can save complete snapshots before either receives the storage event. I synchronized the Knowledge Capture buttons in two Chrome pages. Both inputs cleared in eight trials. Only one new note survived each pair. In five separate Alt+N trials, both windows reported success and dismissed the editors. Three pairs lost one note. Serialize the read, insert and save across windows. Reload the latest suite inside the lock, reject stale revisions, and publish successful changes to the cache. Test both entry points with simultaneous distinct notes.

2. **Blocker — shuffling a quote removes another window’s new task.** `src/qiqqa_start_hub.ts:64–72,201–204` saves the object captured when Home rendered. `src/qiqqa_start_hub_state.ts:225–230` replaces the entire store. With both windows on Home, A saved a task while board writes failed. B clicked Shuffle. The Home task and retry marker disappeared. A’s retry reported a changed task. Repeating after a successful capture left only the board row after reload. Apply Home edits to a fresh snapshot under a shared lock, with revision checks for competing task changes.

3. **Major — a remote save discards a failed Knowledge draft.** A denied note write retained the Quick Capture input as promised by `src/knowledge_productivity_suites.ts:196–205`. B saved a different note. The storage handler at `src/knowledge_state.ts:86–90` rebuilt A’s input at `src/knowledge_productivity_suites.ts:145,165–170`, losing the draft. Preserve the text and destination across redraws. Clear only the submitted version after success.

4. **Major — Reader closes an unsaved equation.** `src/reader_equation.ts:161–165` immediately closes the editor after calling a void callback at `src/qiqqa_reader_types.ts:168`. The async save at `src/main_tab_reader.ts:64–69` can still fail. I edited a cropped equation, denied Knowledge writes and clicked Clip to Note. The edited LaTeX vanished, no note persisted and the error arrived after dismissal. Return and await a boolean save result. Keep the editor open on failure or intervening edits.

5. **Major — parallel activity updates lose credit.** In the two Alt+N trials where both notes persisted, total points rose by two each time. Each note should add two at `src/main_feature_atlas.ts:170–173`. `src/focus_productivity.ts:179–182` reads and replaces the whole productivity store without serialization and ignores save failure. Serialize those edits independently or derive activity from durable capture records with unique IDs. Test two concurrent confirmations and retries.

6. **Minor — Copilot reports success before saving.** On denied Knowledge writes I observed immediate export confirmations from both Grounded Q&A and Related-Work Draft at `src/cpu_lab_wire_tools.ts:192–194,465–467`, then an error and zero notes. Remove both premature messages and rely on the awaited result in `src/main_workspace.ts:565–569`.

7. **Minor — a successful note leaves Home activity stale.** After Send, `src/main_feature_atlas.ts:170–173` recorded two points. Home still showed zero until reload. `src/focus_panel.ts:244–249,339–342` refreshes charts on session changes, while ordinary productivity events refresh only the goal. Notify the charts after local pulse commits and on remote productivity changes.

**Verification.** All 81 targeted Node 22 tests passed. Isolated offline Chrome probes confirmed goal conflict handling with and without Web Locks, a third edit during review, failed edits across redraws, paper navigation after retry, scratchpad conflict resolution, and accurate direct destination failures. Muted playback required a click and stopped on track change, reload and completion. A paused session retained fractional time. Retrying after midnight credited its deadline day exactly once. Breaks added nothing. I traced ink and callout save checks in code. No build, native WebView or physical audio test was run.
