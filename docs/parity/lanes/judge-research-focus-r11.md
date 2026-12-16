# Independent Research Focus review, round 11

| Category | Score / 10 |
| --- | ---: |
| A Correctness | 9.3 |
| B Lane promises and parity | 9.5 |
| C Guardrails and security | 9.7 |
| D Data safety and sync | 9.4 |
| E UX and accessibility | 9.3 |
| F Code quality and tests | 9.6 |

**Fail. Zero blockers and two major findings.** I reviewed `a536631` against `51ef470`. Both round-ten reproductions passed. The pass threshold is 9.5 in every category. Paths are relative to `apps/desktop`.

1. **Major. Deleting the next cram card prevents rating the remaining cards.** Create two Basic cards, start a custom cram session, open Browser and delete the first queued card. Return to Study, reveal the remaining card and select Good. Folio says “Study data changed. Check the latest card before rating it.” The remaining card stays at zero reviews. I reproduced this in two fresh Chrome profiles. In the second I reloaded, returned to Study and tried Good again. The same refusal persisted, the daily history was empty and the deleted ID still headed the active queue.

   `src/knowledge_anki_io.ts:85–94` removes the card and metadata but leaves the queue unchanged. `src/knowledge_anki.ts:29–33` skips missing cards for display. The new stale-rating check at `src/knowledge_anki_rating.ts:32–36` compares the displayed card with the unfiltered first ID. Prune deleted IDs in the same write as deletion and normalize older or restored queues under the writer. End empty sessions. Keep the version check against concurrent changes. Test deletion followed by reload, rating and undo.

2. **Major. Keyboard input in the restore dialog can save a rating behind it.** With an unrevealed card in Study, export Knowledge, open the downloaded file for restore, focus Cancel and press Enter. The review stayed open while the hidden card revealed its answer. Pressing 3 saved Good, changing the card from zero to one review and adding a daily count while the dialog remained open. No restore had been confirmed.

   `src/knowledge_backup.ts:180–204` presents the review as a modal. `src/ui_modal.ts:40–69` handles Escape and Tab. The window handler at `src/knowledge_anki_study.ts:45–74` still handles Enter and rating keys when a dialog button has focus. Suspend Study shortcuts while a modal is active. Let focused buttons handle Enter and Space. Add a keyboard regression that verifies Cancel dismisses the review and that study keys cannot mutate cards while reviewing.

## Verification

All 125 targeted Node 22 tests passed serially across Focus clock and destinations, Home sync, Knowledge backup, writes, legacy transfers and relations. `tests/unit/knowledge_backup.test.ts:187–365` covered 52 tasks and an earlier memo and checklist through recovery, refused writes, stale merge decisions, distinct removed copies, absent daily history, cram undo and an identical restored rating.

I ran both pinned scenarios from `e2e/focus_safety.spec.ts:118–245` through a temporary Playwright harness against the production preview on port 45848. Both passed, including a queued peer sync, rejected Home pause, review after reload, red-to-blue flag change and undo queued behind a peer restore. The custom probes used the same muted offline Chrome setup at 1024 × 576 with high contrast. No page errors or external requests were recorded. The first combined probe timed out locating Show Answer after reload. The isolated cram rerun explicitly reopened Study and confirmed the refusal.

No full suite, build, installed WebView, physical audio or system clipboard testing.
