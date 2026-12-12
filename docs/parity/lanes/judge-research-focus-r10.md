# Independent Research Focus review, round 10

| Category | Score / 10 |
| --- | ---: |
| A Correctness | 9.3 |
| B Lane promises and parity | 9.5 |
| C Guardrails and security | 9.7 |
| D Data safety and sync | 9.1 |
| E UX and accessibility | 9.4 |
| F Code quality and tests | 9.6 |

**Fail. Zero blockers and two major findings.** Reviewed `fcdc48f` against `51ef470`. All ten round-nine reproductions passed. Two further tests exposed interactions with the new Knowledge restore. Paths below are relative to `apps/desktop/src`.

1. **Major. Restoring Knowledge can remove Home tasks without warning and evict earlier recovery copies.** In Chrome I enabled sync, backed up the empty Research To-Dos board, added a task on Home and waited for sync. Restore showed Rows 1 → 0 and asked to replace Knowledge. It said nothing about Home. Confirming moved the task out of Home into Removed through reload.

   I repeated this with the real store functions and in-memory storage, starting with one previously removed row containing a memo and checklist. After adding and syncing 52 tasks, restoring the empty board left zero live tasks and 50 removals. The old memo was absent from every key. “Before last restore” returned all 52 live tasks, left 50 of those same IDs listed as removed and could not recover the earlier memo. Clicking Restore on a live ID returned success and only reduced the removal count.

   `knowledge_backup.ts:69–102,135–144` reviews and protects Knowledge alone. `home_todo_sync_wiring.ts:49–66,259–274` automatically reconciles the replacement as ordinary edits. `home_todo_sync.ts:334–338,408–411` interprets missing rows as deletions. Home discloses its 50-copy limit at `home_hub_panels.ts:142–144`. The restore review omits the consequences of applying that limit. Pause automatic sync under the shared writer when replacing a connected board. Review the Home changes before resuming, recheck both records and preserve recovery entries. Reconcile stale removals on reversal. Cover replacement, recovery, rejected writes and a pending sync in another window.

2. **Major. Undo Last Rating can overwrite restored card metadata.** In Chrome I created a Basic card, flagged it red and downloaded a Knowledge backup. I changed its flag to blue, revealed the answer and rated it Good. Restoring the untouched backup correctly returned the card to zero reviews and a red flag. Undo Last Rating was still offered. Clicking it changed the flag back to blue and wrote a zero entry into the previously empty daily review history. Both persisted after reload.

   `knowledge_backup.ts:97–102,153–159` invalidates the suite cache while retaining the window’s rating history. `knowledge_anki.ts:100–101,112–135` then restores the entire earlier card, metadata and daily count by ID. Clear the review stack on replacement and recovery. Validate the post-rating version before undo in every window so an older snapshot cannot overwrite a peer’s later edit or restore. Add a regression using an actual exported backup.

## Verification

All 138 targeted Node 22 checks passed across Focus clock and destinations, Home sync, Knowledge backup, writes, legacy transfers, relations, Clipboard Stack output and Knowledge transfers. All 18 cases in `e2e/focus_safety.spec.ts` passed serially on Arthur high contrast with the supplied production preview. These included delayed and denied writes, protected Home and card drafts, reopened pending board transfers, a rejected timer deadline, keyboard ratings and both full-column capture routes. The two additional Chrome probes used a fresh 1280 × 800 profile with zero page errors or external requests. I repeated the 52-task store probe twice. The duplicate Removed entries persisted in both runs.

Used muted Chrome, simulated desktop close events and synthetic test records. FIFO coverage used tests and source inspection. No physical clipboard, installed WebView, physical audio, build or full-suite run.
