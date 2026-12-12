# Research focus sessions

Implemented on `codex/research-focus`. Independent review and shared-shell integration are pending.

| Area | Behavior | Desktop files |
| --- | --- | --- |
| Timer | One deadline across Home, dashboard, reloads and other windows. Pause preserves fractional seconds. Focus presets are 10/25/50 minutes, breaks 5/10/15. Custom durations and an optional daily goal are available in Settings. | `focus_clock.ts`, `focus_panel.ts`, `styles/focus_panel.css` |
| History | A completed focus interval credits its deadline's local day. The seven-day chart includes genuine legacy counts. Breaks and resets earn no minutes. Activity reaches the Home heatmap and the scratchpad saves only its field. | `focus_productivity.ts`, `qiqqa_start_hub*.ts`, `quick_capture.ts` |
| Audio | Quiet keys and Low tide are original synthesized loops. Rain, brown noise and the two-tone hum remain available. Playback needs an explicit click, honors zero gain and can stop at the deadline. No remote assets or new dependencies. | `focus_music.ts`, `focus_soundscape.ts` |

The shell imports `styles/focus_panel.css` and mounts `mountFocusStatus`. Dashboard and project actions use `mountFocusPanel` and `setFocusGoal`. Register `folio_focus_sessions_v1` for Vault backup and keep `folio_focus_run_v1` device-local. The active timer never travels with a backup.

## Verification

Node 22 typecheck and 74 targeted unit and guardrail tests passed, including `tests/unit/focus_clock.test.ts`. A local Vite production build supplied the shared CSS, layer entries and status host in memory. Offline Chrome passed all 30 `e2e/focus.spec.ts` checks across 10 personas. The checks cover competing windows, F1 and Shift+F1, reloads, storage exhaustion, scratchpad edits during a timer, accessibility and audio controls. All eight Home regressions passed for Mateo and Arthur.

Web Locks serialize timer writes where supported. Older WebViews rely on a fresh read and the completion ID to prevent repeat credit. Browser clocks simulated sleep. Physical audio devices and native WebViews still need desktop testing.
