# Research overview

The dashboard preserves edits when archiving or restoring a project, reranks the reading queue after task completion, and keeps the on-screen card order and keyboard order aligned. Previewing card visibility works even when the saved layout hides those cards. The command palette moves focus to the requested section on ordinary launches. More specific destinations, including a Focus goal, retain priority.

| Files | Local checks |
| --- | --- |
| research_dialogs.ts, research_dashboard.ts, styles/research_dashboard.css | Both archive actions, saved and unsaved fields, hidden cards, applying and canceling, task completion and reopening |
| main_research.ts, research_shared.ts, research_studio.ts | Palette navigation and switching layouts on wide and narrow windows |
| e2e/research_studio.spec.ts | Mateo and Arthur on a production build, plus TypeScript and Vite |

Nine of the first ten cases passed. Arthur's completed row left the DOM before Playwright could finish its uncheck assertion. The test now verifies the row first, uses Space to reopen it and checks that Read next updates. Both profiles passed two repetitions of the revised test. Separate review still required.

## Round 2 follow-up

A Home task completed in another window could stay in Read next and replace a saved focus goal. Overview now listens for changes to Home data, checks again on return and updates the task list and reading order together. The task filter stays in place. Keyboard focus remains on the same control when possible. Even a click already waiting for the goal writer must recheck the current task ID, text, open state and workspace before it can save.

Changed research_dashboard.ts, research_shared.ts, research_studio.ts, main_research.ts and e2e/research_studio.spec.ts. A two-page regression completes and reopens a task, queues a goal behind a held Web Lock, then completes the source before releasing the writer. The old goal survives and selecting the reopened task still succeeds. TypeScript and the Vite build passed. All eight focused production cases passed on Mateo and Arthur, including archive and layout regressions. Fresh review still required.
