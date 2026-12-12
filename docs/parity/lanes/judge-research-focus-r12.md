# Independent Research Focus review, round 12

| Category | Score / 10 |
| --- | ---: |
| A Correctness | 9.7 |
| B Lane promises and parity | 9.6 |
| C Guardrails and security | 9.7 |
| D Data safety and sync | 9.7 |
| E UX and accessibility | 9.6 |
| F Code quality and tests | 9.6 |

**Pass for the requested regressions. Zero blockers.** I reviewed `4a9af50` in the pinned `b6aeebf` preview. Every category clears 9.5. I scored parity against the Focus lane promises because the Zotero matrix has no Cram row. Paths below are relative to `apps/desktop`.

1. **Resolved. Deleting the next Cram card.** `src/knowledge_state.ts:97,191–197,228` filters the queue on read and before a confirmed save. It preserves live IDs in order, including repeats, and ends an empty session. `src/knowledge_snapshot.ts:124–131` checks the saved queue type. `src/knowledge_anki_rating.ts:27–36` still rejects stale and out-of-order ratings. After I deleted the first queued card and reloaded, Good credited the survivor once and ended the session.

2. **Resolved. Study keys during restore.** `src/knowledge_anki_study.ts:45–80` checks the active control and visible modal before acting on shortcuts. `src/knowledge_backup.ts:180–204` keeps Cancel and Replace in the review dialog. Pressing Enter on Cancel closed the dialog without revealing the answer. Pressing Space on Cancel left an already revealed answer visible. Rating, bury, suspend and undo shortcuts left the saved study record unchanged.

3. **Retained. Restore guards.** `src/knowledge_backup.ts:104–154` rechecks both stores and the recovery slot, writes the sync pause before replacing Knowledge and clears local undo. `src/knowledge_anki_rating.ts:9–21,68–92` still checks the restore identifier and saved rating before undo. A denied Home pause blocked replacement. A queued peer sync stayed paused through reload until review. A queued undo could not overwrite the restored red flag or add a daily count.

## Verification

All 12 Node 22 tests in `tests/unit/knowledge_backup.test.ts` passed serially. Lines 187–390 cover the 52-task recovery, write failures, stale merges, older Cram queues, denied undo and an identical restored rating.

Four serial Playwright cases passed against the local production preview on port 45852. Three came from `e2e/focus_safety.spec.ts:118–295`. My fourth restored a synthetic backup with two missing IDs and a repeated live ID. Rating the card Again kept both live entries. With an actual undo available, I tested shortcuts on Cancel and after blurring it. Escape left the rating intact. Ctrl+Z back in Study restored the exact original study fields with the repaired queue. Deleting the last card cleared both entries and stopped Cram.

The external harness used muted Chrome at 1024 × 576 with high contrast, isolated synthetic profiles and a mock clipboard. No page errors or external requests were recorded. This review excluded the full suite, builds, installed WebView, physical audio and the system clipboard.
