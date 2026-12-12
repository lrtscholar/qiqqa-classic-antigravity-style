# Focus room · independent review 2

| Category | Score |
| --- | ---: |
| A. Correctness | 9.3 |
| B. Parity with the room brief | 9.4 |
| C. Guardrails and security | 9.9 |
| D. Data safety and sync | 9.8 |
| E. UX and accessibility | 9.2 |
| F. Code quality and tests | 9.5 |

**Fail.** Zero blockers, one major finding and one minor finding. Each score must reach 9.5. I reviewed `1396f65` against `51ef470`. I used `research-room.md` for parity because the Zotero matrix has no Focus room row. Source paths are relative to `apps/desktop/src`.

## Findings

1. **Major. A single click can show the wrong day’s history.** `focus_insights.ts:62–70,71–88,132–135`. At 1280 × 720, open the room, choose 28 days and click the first day once without scrolling. The details begin below the viewport. During mouse-down, the focus handler scrolls the first button’s center from y=600 to y=547. Mouse-up misses it, so the click handler never selects it. With a November 1 test clock, October 5 had focus while November 1 remained pressed and the details showed today’s 10 minutes. A second click on October 5 showed its correct 35 minutes. I also reproduced this at 768 × 500 and 360 × 420 with the details below the fold. Defer scrolling during pointer focus until the click selects the day. Keep the existing reveal on keyboard entry and navigation. Add a one-click regression asserting the pressed date and displayed minutes before moving focus. `../e2e/focus_room.spec.ts:572–588` checks keyboard visibility but misses this initial viewport.

2. **Minor. Keyboard focus disappears at queue boundaries.** `focus_room_music.ts:152–153,177–190`. Add two WAVs with repeat off. Tab from Music queue to Next track and press Enter. Track two is selected, Next disables and focus drops to the document body. Shift+Tab from the queue to Previous track and Space reproduces it in reverse. This happened both before Play and during playback. Another Tab returns to the dialog. The immediate body check runs too early. Capture the initiating button before refreshing and focus the queue if that button becomes disabled. Test both ends with the keyboard.

## Round 1 verification

All six original reproductions passed.

- A completed task queued behind the goal lock could no longer replace the saved goal. New typing won. `focus_goal.ts:118–128`, `focus_room.ts:51–69`.
- Simulated desktop close exposed Keep editing and Discard by keyboard. Reopening restored unsaved settings. `native_close.ts:26–35`, `focus_room.ts:187–194`, `focus_panel.ts:501–540`.
- Denied locks and writes produced in-room errors. Timer, preset, settings and sound retries worked. `focus_panel.ts:326–338,368–425`.
- Calendar Tab, End, Arrow Up and Home kept the day and details reachable with a completion notice. `focus_insights.ts:62–88`, `styles/focus_room.css:58–60`.
- Successful playback cleared its own error and preserved a newer queue notice. `focus_panel.ts:448–461`.
- First-run Home exposed the launcher before and after Escape at 360 × 410. `styles/qiqqa_classic.css:2005–2009`.

## Tests and limits

All six room unit tests and all 13 room browser cases passed serially on Windows with Node 22 and muted headless Chrome against the pinned production snapshot. Independent probes verified all four scenes, newer edits during a delayed settings save, cross-window goal conflict recovery, repeat, seek, URL release and midnight rollover after the autumn clock change. Unfinished and undated minutes stayed out of the totals. I used disposable profiles, generated WAVs and localhost-only requests. No installed WebView, physical speakers, other platforms, rebuild or full suite were tested.
