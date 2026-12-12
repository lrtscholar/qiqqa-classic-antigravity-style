# Research focus sessions

Implemented on `codex/research-focus`. The first independent review found eight issues. The second found one blocker, two major issues and one minor issue. All four now have fixes and regression coverage awaiting fresh review.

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

## Verification

Node 22 typecheck, the integrated Vite build, the npm license gate and 164 targeted unit and guardrail checks passed. Storage tests interrupt both preference and completion writes, deny reads of both legacy sources and exercise stale drafts. Offline Chrome passed 70 `e2e/focus.spec.ts` checks across ten personas, including competing windows with and without Web Locks, reloads, storage failures, draft conflict recovery, live charts, accessibility and actual Web Audio gain. All eight Home checks passed for Mateo and Arthur.

Web Locks serialize timer and scratchpad writes where supported. Older WebViews use fresh reads and a completion ID to prevent repeat credit. Scratchpad comparisons there cannot serialize truly simultaneous edits. Unsaved drafts survive modal dismissal in the same window. Copy them before reloading or closing the app. Browser clocks simulated sleep. Physical audio devices and native WebViews still need desktop testing.
