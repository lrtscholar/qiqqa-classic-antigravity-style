# Research Studio Overview judge, round 3

**Pass** on Windows production snapshot `94f3c5d`. Zero blockers, zero major findings, one minor finding. The Zotero matrix has no direct counterpart for Overview. I judged parity against the Studio ledger and desktop keyboard conventions.

| Category | Score / 10 |
| --- | ---: |
| A Correctness | 9.5 |
| B Parity | 9.6 |
| C Guardrails and security | 9.8 |
| D Data safety and sync | 9.7 |
| E UX and accessibility | 9.6 |
| F Code quality and tests | 9.5 |

## Finding

1. **Minor. Changing the filter while a local task save waits can leave the view stale.** In a fresh two-page profile, hold `folio-home-knowledge-writes` in B. In A, check “Verify method @ahrens2022smart” and choose Show completed while the write is queued. Release the lock. Storage and B show completion. A still says “0 of 1 complete” and “No completed tasks yet.” Read next still ranks *How to Take Smart Notes* first for “Linked to active To-Do.” I reproduced this twice. Opening Brief and returning to Overview before release also left the old row on screen. Switching filters again refreshed it. No task data was lost.

   In `apps/desktop/src/research_dashboard.ts:109–114,136–146`, a rerender disconnects the checkbox and its completion handler returns before refreshing. The writing page receives no storage event for its own change. Extract the reconciliation callback at `research_dashboard.ts:173–183` and call it when a write finishes with the original checkbox detached. This also updates a newly mounted dashboard without moving focus back to the old row. Add a held Home lock test alongside `apps/desktop/e2e/research_studio.spec.ts:128–192`.

## Round 2 retest and regressions

- A peer completion removed the task clock and reading priority, moved focus to Show completed, and preserved the saved goal. Reopening restored priority. Both transitions also updated Read next with the task card hidden. Two concurrent completions of distinct tasks converged in both windows.
- With the goal lock held, completing the source in B prevented A’s queued click from replacing the saved goal and produced the stale-task warning. Reopening and choosing the task saved the goal. Leaving Overview while waiting also preserved the old goal. Verified the check through `research_dashboard.ts:121–130,295–318`, `research_studio.ts:351–355`, `main_research.ts:239–251,272–282` and `focus_goal.ts:115–128`.
- Dirty Archive and Restore were blocked. Saved question and word target survived restoration. Hidden cards previewed, canceled and applied. Library first placed Browse papers next after Brief at 1366, 390 and 1366 pixels without horizontal overflow.

## Limits

All 13 selected Home and Studio unit tests passed serially under Node 22. Used disposable muted Chrome on loopback with clipboard access replaced. No page errors or off-origin requests observed. A setup timeout when reusing a peer after a project change was resolved by rerunning the two-writer case in a fresh profile. No native WebView, live board sync or screen-reader testing.
