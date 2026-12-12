# Research focus sessions

Implemented on `codex/research-focus`. The first two independent reviews found twelve issues. The third found one blocker and one major issue. Both have fixes and regression coverage awaiting fresh review.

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

## Verification

Node 22 typecheck, the Vite build, the npm license gate and 356 targeted unit and guardrail checks passed. Storage tests cover competing edits, interrupted saves, both legacy Home sources, failed destination writes and a lost Home confirmation after a board save.

Offline Chrome passed 110 Focus checks across ten personas. After strengthening board retries I rebuilt and ran all 30 Quick Capture checks, including 10 reruns. All 24 Home, Knowledge and Research Catalog checks passed for Mateo and Arthur. These included project edits across windows both with Web Locks and with IndexedDB alone.

Timer writes use Web Locks where available, fresh reads and a completion ID to prevent repeat credit. Goals and scratchpads require local IndexedDB access for safe writes. Unsaved drafts survive modal dismissal in the same window. Copy them before reloading or closing the app. Browser clocks simulated sleep. Physical audio devices and native WebViews still need desktop testing.
