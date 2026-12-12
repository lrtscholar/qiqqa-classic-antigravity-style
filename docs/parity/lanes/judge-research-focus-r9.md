# Independent Research Focus review, round 9

| Category | Score / 10 |
| --- | ---: |
| A Correctness | 8.8 |
| B Lane promises and parity | 9.1 |
| C Guardrails and security | 9.1 |
| D Data safety and sync | 7.8 |
| E UX and accessibility | 9.1 |
| F Code quality and tests | 9.3 |

**Fail. Three blockers, six major findings and one minor finding.** Codex reviewed `364e5bb` against `51ef470`. Source paths are relative to `apps/desktop/src`.

1. **Blocker. Knowledge backup and restore lose confirmed notes.** A kept its Markdown editor focused. B saved a second note. A saw both in storage, yet Backup reported a complete export containing only the first. Restoring that file and reloading left only the first note. Separately, a snapshot with `obsidian.notes = null` reported a complete restore. An unrelated task save then persisted zero notes. `knowledge_productivity_suites.ts:475–502` exports the mounted view and checks only three truthy sections before replacement. `knowledge_state.ts:64,557–562,648–661` defaults malformed notes to empty and defers redraw during editing. Export a fresh validated snapshot under the writer. Validate the entire import, review replacement counts, compare the current revision again and retain a recoverable pre-restore copy.

2. **Blocker. Restore with sync off destroys board details.** I saved a memo and checklist step on a synced task, deleted it on Home and verified both in Removed. Stop sync → Restore reported “Restored.” Re-enabling sync and reloading left both fields empty, no removed copy and neither string anywhere in local storage. `home_todo_sync_wiring.ts:256–267` consumes the copy and projects only shared fields through `home_todo_sync.ts:175–194,423–432`. Keep the full row pending until the board acknowledges restoration. Test resumption with custom fields, notes and steps.

3. **Blocker. A failed manual card save erases the draft immediately.** Denying Knowledge writes and clicking Save on a Basic card cleared the front, back and tags. Zero cards persisted. Retry reported an empty front. `knowledge_anki_creator.ts:71–81,153–156` reads the form only at submission. `knowledge_state.ts:155–156,644–665` redraws after failure. Retain and protect the complete draft, including deck and source, until its exact version saves or is discarded.

4. **Major. A rejected Home submission disappears behind newer input.** I held the writer and denied writes, submitted A, typed B and released the writer. Saving B removed the close warning. Only B remained. This reproduced for both tasks and parked thoughts. `home_quick_drafts.ts:65–96` keeps one version per kind. Retain failed submissions and their options separately, with retry and discard.

5. **Major. A rejected checklist addition has no close protection.** The failed text remained in the drawer, but reload raised no prompt and returned an empty input and checklist. `knowledge_notion_peek.ts:20–63` keeps a separate draft map outside `knowledge_state.ts:26–29,552–556`. Register pending and failed steps by board and row with both close guards.

6. **Major. Sound continues past a failed deadline.** With Stop sound enabled I denied only timer IndexedDB access. Two simulated minutes after zero the hum graph was running at nonzero gain, the status read “Focus 00:00” and the panel offered Retry save. Retry stopped playback and credited once. `focus_panel.ts:201–205,269–288` stops inside the locked callback. Silence the expired local session before waiting for storage and show the retry state in the status bar.

7. **Major. Both capture routes exceed column limits.** I capped Idea at one with one card present. Knowledge Quick Capture and Alt+N each reported success. Three Idea cards survived reload. `knowledge_actions.ts:403–423` inserts directly. Check `wipBlocks` under the writer for each destination and retain blocked submissions for retry.

8. **Major. Custom DB persists fabricated work.** Naming an empty database created “Initial Scholarly Milestone” with score 90, a deadline and checklist step through reload. This inherited seed at `knowledge_notion_wiring.ts:65–83,96–99` should use an empty rows array. Extend the empty-template test to Custom DB.

9. **Major. Ratings exclude keyboard users.** Reading Queue stars measured 12 × 19 CSS pixels, lacked names and roles, and rejected focus. Clicking saved a rating. Replace the spans and click-only wiring at `knowledge_notion.ts:113–120` and `knowledge_notion_wiring.ts:282–289` with labeled radio controls and 24-pixel targets.

10. **Minor. Alt+N does not identify its board.** I opened the scratchpad from Publications, typed a task and switched to Experiments in a second window. The board behind the modal changed and the task went to Experiments. Neither the action nor confirmation named it. `quick_capture.ts:122,322–346` sends only the line on first submission. `focus_tasks.ts:74–84` picks the current database at that point. Show and retain the selected board with the draft, as the Knowledge toolbar now does.

## Verification

All 87 targeted Node 22 checks and 92 serial offline Chrome cases passed in Arthur high contrast, including all eight round-eight regressions. Thirteen additional disposable probes ran twice. The final run recorded no page errors or external requests. I verified third-version goal review, one deadline across palette, task and status, reset without credit, four looping buffers, both oscillators and zero gain. No new package dependencies. All 57 inspected changed TypeScript modules stayed below 1,000 lines. Used supplied production preview, simulated clocks, muted or simulated audio and a simulated desktop bridge. No build, full suite, installed WebView or physical audio test.
