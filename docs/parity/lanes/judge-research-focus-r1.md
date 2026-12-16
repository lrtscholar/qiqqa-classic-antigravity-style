# Independent focus review, round 1

| Category | Score / 10 |
| --- | ---: |
| A Correctness | 8.2 |
| B Lane promises | 8.6 |
| C Guardrails and security | 8.9 |
| D Data safety and sync | 6.9 |
| E UX and accessibility | 8.8 |
| F Code quality and tests | 9.0 |

**Fail. One blocker.** I reviewed the integrated focus lane identified as c91fa07 and the working shell against research-focus.md. Paths below are relative to apps/desktop. All 14 focus_clock unit tests passed on Node 26. I also ran in-memory fault and race probes. I did not run a browser, build or physical audio test.

1. **Blocker — a timer can overwrite the scratchpad and goal after a failed read.** At src/local_store.ts:167–172, readLocal converts a read exception to null. At src/focus_productivity.ts:58–60 and 89–92 that means empty defaults, which a focus completion writes back. I injected a throwing getItem with a working setItem for the productivity key. A saved note and goal both became empty with no read warning. Distinguish unavailable from absent, block writes on failed reads and preserve any in-memory edits. Test that the original bytes survive.

2. **Major — partial completion can permanently miss the heatmap.** At src/focus_clock.ts:186–198 and src/focus_productivity.ts:89–93 the first write marks the session credited, then the activity callback ignores a failed write. Failing only the productivity key yielded one 25-minute session, an empty heatmap, a cleared clock and no retry on reload. A crash between writes has the same gap. Derive focus points from durable session records or persist an idempotent pending activity update with its session ID until acknowledged. Test each interruption independently.

3. **Major — two windows can record duplicate activity.** At src/focus_panel.ts:274–294 the fallback runs without serialization. Feeding two windows’ pre-write snapshots to src/focus_clock.ts:184–194 produced one session but six points instead of three. The completion ID check only sees the supplied snapshot. Even with Web Locks, the goal and scratchpad write the whole productivity object outside the timer lock at src/focus_panel.ts:126–131 and src/quick_capture.ts:69. Use a transactional per-session record and separate or serialize field updates. Test simultaneous snapshots, including a goal edit during completion.

4. **Major — a failed preference write reverses mute.** At src/focus_panel.ts:403–411, 328–332, 284 and 261–263 an unsuccessful save reloads the old gain. I exercised the handlers with stub elements and an audio graph. Moving the slider to zero set gain to 0, then releasing it under quota failure restored 0.098 during playback. Keep a window-local gain override until saved or explicitly changed. Verify zero survives refresh and report the unsaved preference.

5. **Major — undated history is assigned to today.** At src/qiqqa_start_hub_state.ts:197–199 the loader invents a date before src/focus_clock.ts:62–67 validates legacy data. An undated record with 50 minutes and two sessions appeared in today’s totals. Preserve undated history separately and require an explicit valid date for daily charts. Test migration both before and after a Home edit.

6. **Major — closing the scratchpad discards a failed save.** At src/quick_capture.ts:18–28, 69–73 and 109–112 the warning disappears with the only copy on Done, close, backdrop click or repeated shortcut. Keep the failed draft across reopen and offer retry or explicit discard. Cover all dismissal routes under quota failure.

7. **Minor — weighted points are labeled as actions.** One focus interval adds three points at src/focus_panel.ts:293. The heatmap presents these as three research actions at src/focus_productivity.ts:139–159 and 169–173. Use “activity points” in the chart, accessible description and table, consistent with src/qiqqa_start_format.ts:40. Update e2e/focus.spec.ts:54 and 69.

8. **Minor — timer recovery copies travel in backups.** At src/local_store.ts:145–148 failed validation creates a suffixed key. I verified src/studio_vault_core.ts:15–17 and 95–105 exclude the exact run key but accept its unreadable copy. Exclude recovery keys for device-local records from export and import and test both paths.

The shell, task and paper entry points reach the same panel. I found meaningful tests for pause precision, deadline attribution, gain and original synthesized loops, plus labeled controls and visible keyboard focus styles. I found no remote audio, telemetry or added dependency in the reviewed implementation.
