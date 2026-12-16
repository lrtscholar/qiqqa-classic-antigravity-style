# Independent Focus review, round 2

| Category | Score / 10 |
| --- | ---: |
| A Correctness | 9.1 |
| B Lane promises | 9.3 |
| C Guardrails and security | 9.8 |
| D Data safety and sync | 8.1 |
| E UX and accessibility | 9.5 |
| F Code quality and tests | 9.4 |

**Fail. One blocker, two major findings and one minor finding.** Reviewed the integrated Focus implementation at `f14ec34`, including `b2e0b8f`, against `origin/release/v2.0` at `58e3b46`. Paths below are relative to `apps/desktop`.

1. **Blocker — retrying a scratchpad draft silently destroys a newer saved note.** At `src/quick_capture.ts:66–85` the retained draft has no saved base version. At `src/focus_productivity.ts:109–118` the writer reads the current text for lock checks and overwrites it without checking for changes. I exercised the modal handlers with in-memory storage. A failed to save its edit and dismissed the modal. B successfully saved different text. Reopening A showed only A's draft. Retry reported “Saved locally” and replaced the only stored copy of B's note. Retain the base text alongside the draft across dismissals. Compare against the latest saved value on input and retry, preserve both versions on divergence, and offer explicit resolution. Test both a stale open editor and a dismissed draft.

2. **Major — a preference write can erase an acknowledged completion without Web Locks.** At `src/focus_panel.ts:288–291,340–355` the fallback saves a whole history snapshot to update the volume. I exercised the mounted slider's change handler with Web Locks absent and interleaved window B's `finishIfDue` immediately before window A's storage write. B saved 25 minutes, one session and three points and cleared the clock at `src/focus_clock.ts:193–212`. A then committed its older snapshot with the new volume. Both totals and points disappeared while the clock remained idle on Break. Separate preferences from durable history or serialize these updates across windows in the fallback. Test overlapping preference and completion commits. The existing no-lock test at `e2e/focus.spec.ts:93–128` edits separate text keys.

3. **Major — first save can permanently hide genuine legacy history after a read error.** At `src/qiqqa_start_hub_state.ts:179–181` a failed Home read falls through to an older key or defaults. At `src/focus_clock.ts:121–126` those defaults can then become authoritative in a different, writable key. I denied reads of `folio_home_hub_v10` during the first volume save. With reads restored and locks reset, the original 50 minutes and two sessions remained in Home bytes but vanished from Focus even after restart. Defer migration and retain a retryable completion whenever the required Home source is unavailable. Cover both v10 and v7.

4. **Minor — the open library activity chart can contradict the heatmap.** At `src/qiqqa_start_hub_cards.ts:196` and `src/qiqqa_start_format.ts:25–46`, the library's weekly chart is a snapshot. Completion updates the heatmap and timer at `src/focus_panel.ts:243–277`, leaving “No activity recorded” visible in an already open chart until Home redraws. Refresh that chart's activity portion when totals change and test it alongside the heatmap.

**Evidence.** I ran 59 passing Node 22 tests across `focus_clock`, `local_store`, `studio_vault_core`, `home_v2` and `vite_layers`, plus the in-memory handler probes above using stand-ins for DOM elements. The original failed-read overwrite, interrupted heatmap write, duplicate credit, mute reversal, undated migration, dismissed draft, points terminology and recovery-key issues have targeted fixes. I verified the integrated Vault registry and traced dashboard, paper, task and shell routes. Audio remains local and opt-in. The builder separately reported 88 targeted checks and 60 Playwright checks across ten personas. I did not run a build, Playwright, native WebViews or physical audio tests.
