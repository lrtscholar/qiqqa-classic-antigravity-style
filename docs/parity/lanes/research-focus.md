# Research focus sessions

Implemented on `codex/research-focus`. The first independent review found one blocker, five major issues and two minor issues. All eight have fixes and regression coverage awaiting re-review.

| Area | Behavior | Desktop files |
| --- | --- | --- |
| Timer | One deadline across Home, dashboard, reloads and other windows. Pause preserves fractional seconds. Focus presets are 10/25/50 minutes, breaks 5/10/15. Custom durations and an optional daily goal are available in Settings. | `focus_clock.ts`, `focus_panel.ts`, `styles/focus_panel.css` |
| History | A completed focus interval credits its deadline's local day. The seven-day chart includes genuine legacy counts. Breaks and resets earn no minutes. Activity reaches the Home heatmap and the scratchpad saves only its field. | `focus_productivity.ts`, `qiqqa_start_hub*.ts`, `quick_capture.ts` |
| Audio | Quiet keys and Low tide are original synthesized loops. Rain, brown noise and the two-tone hum remain available. Playback needs an explicit click, honors zero gain and can stop at the deadline. No remote assets or new dependencies. | `focus_music.ts`, `focus_soundscape.ts` |

The shell imports `styles/focus_panel.css` and mounts `mountFocusStatus`. Dashboard and project actions use `mountFocusPanel` and `setFocusGoal`. Vault backs up `folio_focus_sessions_v1`, `folio_focus_goal_v1` and `folio_focus_scratchpad_v1`. The clock and its recovery copies stay on the device.

## First review fixes

- `local_store.ts` locks a key after a failed read, even when the next read would succeed. `studio_vault_core.ts` filters device-local recovery copies on export, import and rollback.
- `focus_clock.ts` saves the completed minutes and session count together. `focus_productivity.ts` derives three activity points per new session, with a baseline that avoids crediting earlier history twice. Undated records stay separate from dated charts.
- Goal and scratchpad edits each write their own key. `quick_capture.ts` retains an unsaved draft across dismissals with a retry control. `focus_panel.ts` preserves the current audio gain through a failed save, including zero.

## Verification

Node 22 typecheck and 88 targeted unit and guardrail tests passed, including `focus_clock.test.ts`, `local_store.test.ts` and `studio_vault_core.test.ts`. The Vite production build supplied shared CSS, layer entries and the status host in memory. A separate in-memory test used the integrated registry to verify clock recovery copies stayed local. Offline Chrome passed all 60 `e2e/focus.spec.ts` checks across 10 personas, including competing windows with and without Web Locks, reloads, storage failures, draft recovery, accessibility and actual Web Audio gain. All eight Home regressions passed for Mateo and Arthur.

Web Locks serialize timer writes where supported. Older WebViews rely on a fresh read and the completion ID to prevent repeat credit. Browser clocks simulated sleep. Physical audio devices and native WebViews still need desktop testing.
