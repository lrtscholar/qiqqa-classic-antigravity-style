# Research focus sessions

Implemented on `codex/research-focus`. The tenth review confirmed all ten round-nine reproductions and reported two further major issues with Knowledge restore. Codex implemented the fixes in `e97d56e` on top of `2d7a7dc`. Independent rescoring is pending.

| Area | Behavior | Desktop files |
| --- | --- | --- |
| Timer | One deadline across Home, dashboard, reloads and other windows. Pause preserves fractional seconds. Focus presets are 10/25/50 minutes, breaks 5/10/15. Custom durations and an optional daily goal are available in Settings. | `focus_clock.ts`, `focus_panel.ts`, `styles/focus_panel.css` |
| History | A completed focus interval credits its deadline's local day. The seven-day chart includes genuine legacy counts. Breaks and resets earn no minutes. Activity reaches the Home heatmap and the scratchpad saves only its field. | `focus_productivity.ts`, `qiqqa_start_hub*.ts`, `quick_capture.ts` |
| Audio | Quiet keys and Low tide are original synthesized loops. Rain, brown noise and the two-tone hum remain available. Playback needs an explicit click, honors zero gain and can stop at the deadline. No remote assets or new dependencies. | `focus_music.ts`, `focus_soundscape.ts` |

The shell imports `styles/focus_panel.css` and mounts `mountFocusStatus`. Dashboard and project actions use `mountFocusPanel` and `setFocusGoal`. Vault backs up `folio_focus_sessions_v1`, `folio_focus_preferences_v1`, `folio_focus_goal_v1` and `folio_focus_scratchpad_v1`. The clock and its recovery copies stay on the device.

## First review fixes

- `local_store.ts` locks a key after a failed read, even when the next read would succeed. `studio_vault_core.ts` filters device-local recovery copies on export, import and rollback.
- `focus_clock.ts` saves the completed minutes and session count together. `focus_productivity.ts` derives three activity points per new session, with a baseline that avoids crediting earlier history twice. Undated records stay separate from dated charts.
- Goal and scratchpad edits each write their own key. `quick_capture.ts` retains an unsaved draft across dismissals with a retry control. `focus_panel.ts` preserves the current audio gain through a failed save, including zero.

## Second review fixes

- `quick_capture.ts` keeps each draft's original saved text through dismissals. Edits and retries compare against the latest version. If someone else saved a change, both versions remain visible. Append, replace and discard each check the reviewed text again. The shared modal restores focus on close.
- `focus_clock.ts` writes preferences separately from completed sessions, including in windows without Web Locks. A volume write can no longer replace another window's completed minutes. A failed read preserves the last known audio level.
- `qiqqa_start_hub_state.ts` distinguishes missing Home data from a failed read of either v10 or v7. An unavailable source defers migration and leaves the completed timer retryable.
- `focus_panel.ts` refreshes the open library chart and heatmap together, without redrawing Home. `qiqqa_start_format.ts` and `quick_capture.ts` now use safe templates and shared CSS. The guardrail baselines dropped by three raw interpolations, one direct HTML write and ten inline styles.

## Third review fixes

- `focus_goal.ts` tracks what each editor displayed. A quota failure, blur, redraw or attempted paper shortcut preserves the pending draft. A conflicting goal shows both versions and offers to keep either or combine them. Each choice checks the reviewed text again. Research Studio waits for a confirmed goal before navigating.
- `local_revision_lock.ts` shares the existing project lock with goals and scratchpads. Each store has its own name and receipt. IndexedDB serializes edits even without Web Locks. The receipt detects delayed storage events before comparing the full text.
- `quick_capture.ts` and `main_feature_atlas.ts` wait for the destination before announcing success, closing a note or awarding activity. A failed note keeps its draft open. `focus_tasks.ts` saves a Home marker and reuses the task id for the board row. Retrying cannot recreate a changed or deleted task or award a second point.
- `knowledge_actions.ts` rolls failed note, board and flashcard inserts out of the live cache. Knowledge, Reader, ink and copilot actions now check the Quick Capture result before announcing success.

## Fourth review fixes

- `knowledge_store_lock.ts` and `knowledge_state.ts` serialize the Home board, Notes and card transfers with a shared IndexedDB transaction and optional Web Lock. Each transfer reopens the latest state and checks its revision before saving. An IndexedDB receipt error after the destination saved no longer prompts a duplicate submission. The separate Home edit and task confirmation changes are on the integration branch.
- `knowledge_productivity_suites.ts` retains the capture text and destination across failures and redraws. The editor clears only the confirmed version. `main_research.ts` awaits linked project drafts, ideas, evidence and flashcards. Live Markdown edits address the original note by id. A failed edit can be retried. A competing edit offers to save a separate copy. The board drawer keeps its row references across captures.
- `reader_equation.ts` leaves the latest LaTeX editable after a failed or delayed clip. `cpu_lab_wire_tools.ts` delegates save confirmations to the destination. `focus_productivity.ts` serializes activity and parking together. `quick_capture.ts` can retry a missing activity point without repeating either destination. `focus_panel.ts` refreshes both open activity charts after local and remote writes.

## Fifth review fixes

- `knowledge_state.ts` and `knowledge_obsidian_wiring.ts` restore pending Markdown by note ID across Pin and redraws. An editor compares its own last displayed or confirmed text. The note title, board title and board memo use the same field checks. Competing edits show both versions and recheck the chosen version before saving. Failed checklist changes stay out of subsequent saves.
- `quick_capture.ts` keeps each missing activity credit with its original transfer and day. A separate action retries only the points, even after editing, inserting a citekey or reopening the dialog.
- `knowledge_legacy_bridge.ts` and `knowledge_clip_targets.ts` commit through the shared writer. Home and Clipboard Stack wait for confirmation from Notes, board memos and Anki before showing success. Rejected transfers retain the clips and memo title. `knowledge_productivity_suites.ts` handles + Anki clicks on new live previews without requiring a redraw.

## Sixth review fixes

- `knowledge_state.ts` checks the original saved payload and advances the revision for each change, including ordinary board, canvas and card changes. A failed mutable view cannot leak into the next save. `knowledge_store_lock.ts` keeps the last serialized revision separate for cross-window coordination. A live editor adopts the full confirmed state only when its previous snapshot still matches.
- `knowledge_obsidian_wiring.ts` reopens the latest vault under the shared writer for Markdown files, templates, note selection and mode changes. A rejected import stays out of the library. Board deletion checks the displayed row again before removing it.
- `focus_board.ts`, `focus_tasks.ts` and `knowledge_actions.ts` preserve the original database and store a fingerprint of the Home task and row with the insert. A confirmation retry never issues another insert. It verifies both destinations, including after reload. `home_todo_sync.ts` leaves pending and Home-only tasks out of automatic sync.
- Quick Capture and the Home card offer **Keep Home only** to leave edited or removed board rows alone. Home can retry the original transfer. **Resume sync** reviews the latest Home and Research To-Dos fields and checks both again before applying the displayed board values to Home. An absent row requires explicit consent to create one. A failed Home save rolls that insertion back.

## Seventh review fixes

- Every browser Knowledge commit now requires the shared Home and Knowledge writer. UI changes capture the displayed version and the requested version before waiting. `knowledge_changes.ts` applies only their differences to the fresh locked record, preserves concurrent additions by id, and refuses incompatible field changes or deletions. Imports, generated cards, classic Notes and Brainstorm, Paper Briefs and the local API await acknowledgement.
- Split Studio keeps the original title and body through navigation, detects equal-length conflicts and offers to save the local draft as a copy. Brainstorm merges separate node moves and insertions, keeps the board available for export and offers retry if saving fails.
- One browser and desktop close guard covers pending, failed and conflicting scratchpad, goal and Home drafts. It also protects split-note and Brainstorm changes. Discarding one reviewed version leaves the other editors protected.
- Home, Research Studio and Quick Capture record a dated receipt in the same write that confirms each task addition or completion. Quick Capture can retry the activity alone after reload. The activity store tracks consecutive receipts and out-of-order retries, preventing double points after a lost acknowledgement or simultaneous retry. A remote activity repaint restores the actual focused region and both scroll offsets.

## Eighth review fixes

- Board table and side-peek controls retain the typed value they originally displayed. `knowledge_state.ts` checks that value, the row and the property under the shared writer. Conflicts show both versions, including a newer change made during review. Text and tag fields can combine both. Status changes recheck the current column limit.
- `focus_revision.ts` gives settings, the active timer, completed sessions and backup restores one IndexedDB receipt. It contains a fingerprint only. `focus_clock.ts` serializes writes with and without Web Locks. A later settings save cannot replay an earlier mute level or clear a newly started break.
- `native_close.ts` makes one desktop close decision for Studio forms, the research draft, Writer, Matrix, reading notes, Knowledge, Home and Focus. An untouched Studio form leaves other editors' protections in force. The test bridge now dispatches to every registered close callback.
- Knowledge Quick Capture shows the target board and keeps it through retries and view changes. A removed target requires another explicit selection. In-flight and failed versions remain protected across navigation and close requests. If the user types during a failed save, both captures remain available to swap, copy, save or discard.

## Ninth review fixes

All ten findings from `judge-research-focus-r9.md` are implemented. The next independent review will determine the scores.

- Knowledge Backup reads the freshly saved record under the shared writer. `knowledge_snapshot.ts` validates the complete version 1 structure, including note metadata, rows, steps and card metadata. `knowledge_backup.ts` compares saved and incoming counts. It requires another review if either saved record changes, including older records without revisions. Before replacement, Folio verifies a device-local recovery copy. “Before last restore” can restore that copy, and the next review offers to download it before rotation. A denied copy stops the replacement.
- With sync off, restoring a removed task needs only Home. `home_todo_sync_wiring.ts` reads the latest Home record inside the shared writer before stopping sync. It retains the original board row, custom columns, memo and checklist with the Home projection until both writes succeed. Later Home changes apply to the shared fields. If a different board row occupies the same ID, sync pauses and offers to restore a separate task.
- `knowledge_insert_drafts.ts` protects each submitted card or checklist step through a slow or rejected write. Both close guards retain the exact version and its destination. Retry or discard it separately from newer edits. The checklist uses the board and row IDs. The card editor keeps the deck, source, page, tags, answer options, cloze hints and image masks. A bidirectional pair is one save. `home_quick_drafts.ts` keeps failed task and parked thought submissions independently with their original options.
- `focus_panel.ts` stops this window’s audio at the observed deadline when Stop sound is enabled, even if the timer writer stalls. A rejected completion shows Retry save in the panel and status bar. A retry checks that the same run is still active before crediting it.
- `knowledge_actions.ts` and `knowledge_db_wip.ts` recheck column limits under the writer for both capture routes. A blocked Knowledge draft can be retried, and a pending Alt+N task can finish the original copy or stay on Home. Pressing Enter shows a confirmed task or step immediately and keeps an empty input focused.
- `quick_capture.ts` and `focus_board.ts` retain the chosen board through a peer switching boards and through reload. The action and confirmation name the destination. A removed board requires another choice. A device-local entry holds the board ID and a fingerprint of the saved text. If that preference cannot save, the dialog keeps the choice in memory and offers a retry. Reopening a pending transfer immediately offers “Keep Home only”.
- `knowledge_db_templates.ts` builds Custom DB with a schema and zero rows. Table and drawer ratings use labeled radio groups with keyboard navigation, visible focus and targets of at least 24 CSS pixels.

## Tenth review fixes

- Knowledge restore and “Before last restore” now review the exact Home record alongside Knowledge and the recovery slot. `knowledge_backup.ts` confirms the Home pause before publishing a replacement under the shared writer. Rejected writes restore the previous slot and sync setting when the reviewed bytes still match. The dialog identifies the Home task and recovery counts and explains the 50-copy limit.
- `home_todo_sync_wiring.ts` checks the saved pause inside the writer, including for queued enable requests. “Review and resume sync” in `home_task_transfer.ts` lists additions on each side and asks which shared field values to keep. The merge checks both records again, keeps all live tasks, leaves detached captures alone and never interprets a missing restored row as a deletion. When a previously removed item returns, the same copy leaves Removed and a different copy stays separately recoverable.
- `knowledge_anki_rating.ts` compares the rated card, metadata, day count, cram state and queue under the writer. A new `knowledgeRestoreId` distinguishes even an identical restored rating from the prior session. A successful replacement or recovery clears local undo. A denied undo remains retryable. A normal undo restores an absent daily entry or metadata record to its original absence.

## Verification

Node 22 typecheck, the Vite build, the npm license gate and 382 targeted unit and guardrail checks passed. Storage tests cover competing edits, interrupted saves, both legacy Home sources, failed destination writes, a lost Home confirmation after a board save and concurrent note revisions.

Offline Chrome passed 110 Focus checks across ten personas. After strengthening board retries I rebuilt and ran all 30 Quick Capture checks, including 10 reruns. All 24 Home, Knowledge and Research Catalog checks passed for Mateo and Arthur. These included project edits across windows both with Web Locks and with IndexedDB alone.

Round four added 130 passing offline Chrome checks across all ten personas. These include simultaneous project and Quick Capture transfers with and without Web Locks, denied and delayed equation clips, live charts, competing Markdown edits and both Copilot exports. After adding the task credit and receipt failure paths, 90 targeted checks passed across the same personas. A final rebuild passed 50 checks on Mateo and Arthur, covering the focused board drawer, Home, Knowledge, the project catalog and Writing. The runs overlap.

Round five passed Node 22 typecheck, the Vite build, the npm license gate and 445 targeted unit and guardrail checks. Offline Chrome passed 120 targeted checks across all ten personas. After extending the title protection, 90 checks passed on Mateo and Arthur, including Home, Knowledge, the project catalog and Writing. A final 12 checks on both personas covered board edits, note titles and denied checklist changes. The runs overlap.

Round six passed Node 22 typecheck, Vite build, the npm license gate and 482 targeted unit and guardrail checks. Offline Chrome passed 30 checks on Mateo and Arthur covering Markdown imports, new Zettels, Pin, original board selection, changed and deleted rows, missing confirmations and linked Writing transfers. After integrating the Home input fixes, six checks passed across both personas, including recovery and a third edit during review. A final ten checks on Mateo covered transfer retry from Home, points, two-window changes and reload. The runs overlap.

Round seven passed the Node 22 typecheck, Vite build, npm license gate and 551 targeted unit and guardrail checks. Offline Chrome passed 40 Knowledge and concurrency cases and 37 Focus and Home cases in Mateo during the fixes. Six targeted Home, Studio and receipt-retry checks passed across Mateo and Arthur. The final Arthur run passed all 20 selected checks, including all 12 recovery cases, Knowledge, Split layouts and Studio. The two-window production tests covered real overlapping view and capture actions, a deliberate 1.6-second storage stall, equal-length split-note conflicts and independent Brainstorm moves. The runs overlap.

Round eight passed Node 22 typecheck, Vite build, the npm license check for 55 shipped packages and all 1,165 frontend units in isolation. A concurrent rerun hit the Journal Pool idle-slice limit once at 217.3 ms during the browser stress tests. The isolated rerun used the original thresholds. Arthur passed all 92 targeted offline Chrome cases across Focus, Home and Knowledge. The cases include two-window edits to the same venue, simultaneous daily goal and mute writes, 1.8-second stalls, a restored-away target board and a simulated native close with an untouched Studio form.

After enabling independent saves of retained captures, I rebuilt and reran 15 overlapping Arthur checks. All passed, including the eight new regressions, the native reading-note and Home close paths, a slow Studio save, concurrent Writer edits and Matrix conflicts. The toolbar test now confirms both drafts become separate notes.

Round nine passed the Node 22 app typecheck, Vite production build, permissive license check for 55 shipped packages and all 1,255 frontend tests with `--test-concurrency=1`. The largest JavaScript bundle measured 496,613 bytes. The largest changed TypeScript file has 940 lines. New unit cases cover malformed and stale backups, quota and interleaving failures, restore collisions, pending custom fields, full columns, board choices and empty templates. The new local keys are excluded from Vault sync. No dependencies were added and no test thresholds were relaxed. Removing inline star styles reduced the required `knowledge_notion.ts` baseline from two to one.

Offline Chrome passed all 180 targeted cases in one serial run across Mateo and Arthur, including 34 new checks. These covered a stale focused Markdown editor, a restore invalidated by another window, denied writes to both stores, a queued Stop sync, a custom property, real browser reload prompts, simulated desktop closes, keyboard ratings and the audio graph at a rejected deadline. The run used the production preview on port 45753. The full browser suite was outside this lane.

After making “Keep Home only” immediately available on reopening a pending transfer, the rebuilt app passed 32 targeted Chrome checks across the same two profiles. Those checks overlap the 180 above. The two additional cases verify that keeping the original Home task after reload leaves the board empty. Together the runs covered 18 new scenarios in both profiles.

One concurrent unit run measured 1.090 ms for the Journal Pool keystroke after sync. The final isolated run passed all 1,255 tests and measured 0.317 ms against the same 1 ms limit. The new cases are in `knowledge_backup.test.ts`, `home_todo_sync_wiring.test.ts`, `focus_destinations.test.ts`, `knowledge_relations.test.ts` and `e2e/focus_safety.spec.ts`. The app typecheck covers `src`. Running a separate standalone TypeScript check on the Playwright spec also needs Node declarations for `Buffer` and `process` used by the specs and shared fixtures. This checkout does not include those declarations.

Round ten passed the Node 22 app typecheck and 95 targeted tests with one worker. Five new cases in `knowledge_backup.test.ts` cover a 52-task restore with an earlier memo and checklist, a queued sync, denied writes, same-revision peer edits, differences on both sides, separate recovery, stale undo, an identical restored rating, absent daily history and a cram session. The runs used synthetic records and the real store functions with in-memory storage.

### Review follow-up on Windows

Sync now consumes the pending automatic pass. A redundant pass had changed the Home revision between a rejected restore and retry. The production test now advances the peer revision deliberately, checks that restore requires fresh review, denies storage and then queues another sync behind the approved restore. Both runs on each of Mateo and Arthur passed alongside the Overview writer cases. The sync wiring and backup unit suites passed 31 checks before the Cram change.

Round 11 found two study issues. Removing a card can no longer leave a missing ID at the front of Cram. The Knowledge loader and writer keep the surviving queue in order, including older profiles. Keyboard shortcuts leave modal dialogs, focused controls and text editing alone. Changed knowledge_state.ts, knowledge_snapshot.ts and knowledge_anki_study.ts. The 12 backup unit cases and four production browser cases passed, covering deletion, reload, keyboard Cancel, rating, undo and backup restore on both profiles. The tests are in knowledge_backup.test.ts and focus_safety.spec.ts.

### Earlier development checks

Both new `e2e/focus_safety.spec.ts` cases passed on Mateo and Arthur in serial offline Chrome runs against the development server on port 45753. Each used a real JSON download and a second window. They checked a rejected Home pause, sync queued behind restore, keeping sync paused through reload, stale review, accessible review controls and the red-to-blue flag reproduction with a queued undo. Initial test runs caught timing issues in the probes. The board test now acknowledges a peer’s later timestamp when present. The card test waits for the review to acquire and release the writer before deliberately holding it. No thresholds changed. Round ten did not run a production build, full suite or installed WebView.

Protected edits and timer writes require local IndexedDB access. Web Locks also serialize access where available. Completed sessions carry an ID to prevent repeat credit. Unconfirmed drafts and the missed note activity queue remain in this window. Resolve or copy them before choosing to reload. Task credits persist through reload. The pre-restore Knowledge copy is one local slot. Recovery requires enough space for that copy and the replacement. Browser clocks simulated sleep and the native close tests used a simulated Tauri bridge. Physical audio devices and native WebViews still need desktop testing.
