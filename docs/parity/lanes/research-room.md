# Focus room

The room opens on Home and inside a Research Studio project. It uses the same clock, target, sound and goal as the small panel. Hiding the sidebar or closing the room leaves the timer running. Escape exits. It does not mark tasks complete. The goal is hidden on the scene unless requested, and the task picker checks the latest task before applying it.

## What to try

- Choose Blue hour, Daybreak, Moonrise or Plain. The large dial shows remaining time and the controls use the existing focus and break settings. The landscape and clock are original, drawn locally with SVG and system fonts. The compact control layout keeps the timer reachable when the window shrinks.
- Review completed minutes and sessions for 7 or 28 days. Select a day by keyboard or pointer, compare the previous period and see undated history separately. The displayed totals do not include an unfinished session.
- Play a built-in sound or explicitly select audio files on this device. Seek, queue, repeat, skip, remove and clear tracks. The list is held in this window, with no upload, file paths in the vault or autoplay on entry. Level bars reflect the audio signal and can be disabled. Reduced motion and an unavailable analyser do not prevent playback.
- On Home, shrink the window while editing a new task. The Quick Start panel folds without replacing the editor. Library controls wrap rather than hiding the working area.

## Changes

- `src/focus_panel.ts`, `focus_goal.ts`, `focus_room.ts` and `focus_insights.ts` connect the existing timer, goal, Home and history. `main_shortcuts.ts` keeps shell shortcuts out of the modal.
- `src/focus_scene.ts`, `styles/focus_room.css`, `focus_room_music.ts`, `focus_playlist.ts` and `focus_soundscape.ts` implement the scenes and audio. `boot.ts` and `vite.config.ts` wire the style and layers.
- `src/adaptive_sidebar_stage.ts`, `qiqqa_start_hub_cards.ts` and `styles/qiqqa_classic.css` handle the narrow Home layout.

## Changes after [independent review 1](judge-research-room-r1.md)

| Finding | Change | Regression check |
| --- | --- | --- |
| A completed task could replace the goal | `focus_goal.ts` and `focus_room.ts` check the unique ID, text and open state again inside the goal lock. The saved goal stays visible while waiting. Newer typing takes precedence. | Complete the task from Home in a second window during a queued Studio save. Repeat with a new goal typed before the lock releases. |
| Desktop close hid recovery | `native_close.ts` dismisses the room before opening a review. A delayed close event cannot take focus back. Unsaved room settings stay in memory for this window. | Reach Keep editing and Discard by keyboard through the simulated Tauri bridge. Reopening the room restores the pending settings. |
| Save errors stayed behind the room | `focus_panel.ts` checks the lock and each save result. It announces failures inside the room and keeps edits available for retry. | Reject the timer lock, deny storage for the timer and preferences, then retry settings, sound, duration and Start. |
| Calendar details were obscured | `focus_insights.ts` reveals the day and details together. `styles/focus_room.css` reserves a separate row for notices. | Hit-test the selected day and details after Tab, End, Arrow Up and Home at 768 × 500 and 360 × 420, including a completion notice. |
| An audio error could survive a successful retry | A successful start clears only a playback error. | Skip a broken generated WAV and play a valid one. Confirm that a newer queue notice survives. |
| The first-run toolbar could leave Home with no height | `qiqqa_start.ts` and `styles/qiqqa_classic.css` let the welcome area and toolbar scroll while keeping the Home cards mounted. | Open and dismiss the room at 360 × 410 with the welcome choice still present. |

## Verification after review 1

TypeScript, a production Vite build and all 55 npm license checks passed on Windows with Node 22. All 26 room cases in `e2e/focus_room.spec.ts` passed in serial headless Chrome runs with the standard and high-contrast profiles. Eight additional cases in `focus.spec.ts` and `focus_recovery.spec.ts` passed, covering concurrent goals, Studio forms, drafts, volume, completion and delayed settings saves.

All six room unit tests passed. The final serial unit run passed 1,300 of 1,302 tests. Two timing checks in `journal_pool_perf.test.ts` missed their limits. Both passed on the preceding run, when the only failure was the stricter Home inline-style count. The updated baseline records 33 inline styles in `qiqqa_start.ts`, down from 35. No journal code or timing limits changed.

Browser tests used disposable storage, blocked external requests and generated audio with output muted. The desktop close test used a simulated bridge. An installed WebView, physical speakers and other operating systems remain unverified.

## Checks before integration

TypeScript, production build (shell-core 496.86 kB), 1,246 serial unit tests including `tests/unit/focus_room.test.ts` and all 55 shipped npm license checks passed. `e2e/focus_room.spec.ts` passed all 70 cases across ten profiles on Windows Chrome for the final goal display. It covers restart and dismissal, dates, keyboard navigation, stale tasks, resized Home, queue lifetime, denied or broken playback, seeking, reduced motion and end-of-timer behavior. Playback used generated in-memory audio in Chrome. Physical speakers and other operating systems were not verified here. Integration and independent review are tracked separately.

## Design references

[Windows Focus](https://support.microsoft.com/en-gb/windows/experience/focus-stay-on-task-without-distractions-in-windows) informed the single session across layouts. [Scrivener targets](https://www.literatureandlatte.com/blog/track-statistics-and-targets-in-your-scrivener-projects) informed the distinction between a working goal and longer-term progress. The implementation follows the platform guidance on [user-selected files](https://developer.mozilla.org/en-US/docs/Web/API/File_API/Using_files_from_web_applications), [playback promises](https://developer.mozilla.org/en-US/docs/Web/API/HTMLMediaElement/play), [audio analysis](https://developer.mozilla.org/en-US/docs/Web/API/Web_Audio_API/Visualizations_with_Web_Audio_API) and [stopping motion](https://www.w3.org/WAI/WCAG22/Understanding/pause-stop-hide.html). No third-party artwork, music or fonts are bundled.
