# Focus Room playback cleanup review

| Category | Score / 10 |
| --- | ---: |
| A Correctness | 9.9 |
| B Parity with intended playback behavior | 9.9 |
| C Guardrails and security | 10.0 |
| D Data safety and sync | 10.0 |
| E UX and accessibility | 9.9 |
| F Code quality and tests | 9.9 |

**Pass by inspection. No blocker, major or minor findings.** I reviewed only the test change against `55338be`. Paths are relative to `apps/desktop/`.

1. **Cleanup.** `e2e/focus_room.spec.ts:211–217` waits for the entire dialog to leave the DOM. The old locator at line 5 can stop matching when Escape clears `open`, before the queued close handler in `src/focus_room.ts:187–196` removes the old player. The new assertion and click both target the Home player.
2. **All ten persona configurations.** `playwright.config.ts:8–20,46–53` varies viewport, scale and palette. `e2e/fixtures.ts:430–438` seeds appearance only. Research Home defaults off (`src/research_project.ts:104–105,124`). Classic Home includes one visible quotes card by default (`src/qiqqa_start_hub_state.ts:138–146,180–183`). `src/qiqqa_start_hub.ts:98–104` mounts its player using `src/focus_panel.ts:43–49,88,598–605`. The selector matches this shared markup across all ten profiles.
3. **Coverage.** `e2e/focus_room.spec.ts:208–238` retains the reduced-motion and accessibility checks, keyboard exit, Pause assertion, audio URL cleanup, queue reopening, persistence checks and offline guards. No production changes or fixed delays were added.

`git diff --check` passed for the test file. I ran no browser, build or Playwright tests. This review makes no claim about their results.
