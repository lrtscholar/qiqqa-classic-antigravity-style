# Judge J2r9 · Z2 library model

Reviewed `9f68aa01f04fc9fdc26a029f869cfc1a3dc24e5e`. The permanent marker is written in the same IndexedDB transaction as the record and primary PDF deletion. Stale restore and autosave consult it inside their write transactions. A live record committed by a prior restore rejects the purge. Opening the library retries pending cleanup, so replacing the original toast alone no longer strands that work.

| Category | Score |
|---|---:|
| A Correctness | 9.3 |
| B Parity | 9.5 |
| C Guardrails and security | 9.6 |
| D Data safety and sync | 8.9 |
| E UX and accessibility | 9.3 |
| F Code quality and tests | 9.4 |

**Fail.** One blocker and one major finding.

1. **Blocker · Deleting a paper can erase saved details of a different paper.** Cleanup in `apps/desktop/src/main_library_model.ts:136–145` clones the current tab's `state.docExtras` and saves the whole map through `apps/desktop/src/main_shell_actions.ts:154–158`. In Chrome, tab B imported *Administrative Behavior*, and both the record and its publisher, Macmillan, were present in storage. Tab A permanently deleted a different paper and reported success. The imported record remained, but its publisher was gone from persistent storage. The collection cleanup also builds its whole-model write from cached state in `apps/desktop/src/library_collections.ts:486–499`. For permanent cleanup, remove only the retired IDs from the latest persisted maps and remove those same IDs separately from the current tab's in-memory state. Add a two-tab regression that preserves an unrelated saved detail and collection membership.

2. **Major · An older cleanup can clear work queued by a newer save.** A stale autosave schedules cleanup at `apps/desktop/src/browser_library_store.ts:123–129`. After awaiting attachment operations in `apps/desktop/src/main_library_model.ts:145–152`, the older cleanup unconditionally clears the same marker in `apps/desktop/src/browser_library_store.ts:211–216`. A Chrome check held tab A's attachment phase open while tab B imported another paper through the UI. B restored stale extra details and correctly left the marker pending while the retired record and PDF stayed absent. A then completed, reported permanent success, and cleared the marker. Reload still left the retired paper's extra details in storage. Give each queued cleanup a generation and acknowledge only the generation that was processed. Leave a newer generation pending for retry. Cover the interleaving with a browser regression.

**Verification.** All 46 focused Node tests passed. An isolated Chrome profile upgraded an IndexedDB v1 database to v2 while preserving live and trashed records and both exact PDF byte sequences. Two independent Chrome runs reproduced the findings through the normal app actions. The commit diff passed the whitespace check. Full persona CI was outside this review.
