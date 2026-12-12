# Research Studio overview judge, round 2

Reviewed `0a33d12` against `51ef470` on Windows. **Fail.** Zero blockers, one major finding. Every score must reach 9.5. The Zotero matrix has no matching dashboard, so parity follows the Studio ledger and existing desktop conventions.

| Category | Score / 10 |
| --- | ---: |
| A Correctness | 9.2 |
| B Parity | 9.6 |
| C Guardrails and security | 9.8 |
| D Data safety and sync | 9.4 |
| E UX and accessibility | 9.6 |
| F Code quality and tests | 9.5 |

## Finding

Paths start at `apps/desktop/src`.

1. **Major. A completed task in another window can still outrank active reading and replace a saved sprint goal.** In A, save a goal and add `Linked peer @ahrens2022smart`. Open Overview in B on the same library. In B, press Space on that task. B shows 1 of 1 complete. Return to A. It still shows 0 of 1 and ranks *How to Take Smart Notes* first with “Linked to active To-Do.” Click its task clock. A now shows “All tasks complete” alongside the completed task as the new goal. The replacement survives reload. I reproduced the stale priority with Home tasks hidden, too.

   `research_dashboard.ts:121–124,139–143,245–261` uses the previously rendered task and relies on local renders or board sync. `home_todo_sync_wiring.ts:49–62` observes Knowledge writes when sync is enabled. A peer Home write never refreshes this dashboard. `research_studio.ts:351–354` and `main_research.ts:272–278` send only text to the goal setter. Refresh the queue and any visible task list on peer changes to `HOME_HUB_STORAGE_KEY`, preserving keyboard focus and removing listeners on unmount. Use the existing `setTaskGoal` check under the goal lock (`focus_goal.ts:115–128`, `focus_room.ts:53–61`) to require the same open task ID and text before replacing a goal. Show a stale-task message on mismatch. Cover two pages, hidden cards and a change while waiting for the lock.

## Round 1 retest

All five original reproductions passed.

- **Archive and restore.** Editing the name, question and target to 3100 blocked Archive and focused Save. A dirty question also blocked Restore. Saving, archiving, discarding the other form and restoring preserved all three fields. Forced quota failures retained edits and selection. A peer edit prevented a stale save and preserved both versions (`research_dialogs.ts:169–205`, `research_project.ts:285–298`).
- **Task ranking.** In one window Space removed the cited book from the top four and reopening restored first place and reason. Due date preceded priority, with undated tasks last (`research_dashboard.ts:74–86,125–136,245–251`).
- **Preview and order.** Both cards previewed in either direction, including from hidden settings after reload. Escape reverted the preview. Apply recovered after a rejected write. At 1366, 390 and back to 1366 pixels wide, Tab from Brief reached Browse papers, the sprint goal or Edit project according to layout. No horizontal overflow (`research_dialogs.ts:218–225,253–277`, `research_dashboard.ts:174–217,253–261`).
- **Keyboard launches.** Ctrl+K from Classic Home focused Overview, Atlas, Writing and Brief. Focus session and Project guide kept their own targets. Enter on a year opened its matching paper list (`main_research.ts:261–263,282`, `research_studio.ts:483–515`).

## Verification limits

Used the production snapshot on loopback in disposable muted Chrome with clipboard access replaced and outside requests blocked. No external requests or page errors observed. All 13 selected Studio and Home unit checks passed serially under Node 22. Did not test an installed WebView, screen reader, live board sync or native sync.
