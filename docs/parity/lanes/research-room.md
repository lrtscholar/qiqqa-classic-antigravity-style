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

## Checks on the room branch

TypeScript, production build (shell-core 496.86 kB), 1,246 serial unit tests including `tests/unit/focus_room.test.ts` and all 55 shipped npm license checks passed. `e2e/focus_room.spec.ts` passed all 70 cases across ten profiles on Windows Chrome for the final goal display. It covers restart and dismissal, dates, keyboard navigation, stale tasks, resized Home, queue lifetime, denied or broken playback, seeking, reduced motion and end-of-timer behavior. Playback used generated in-memory audio in Chrome. Physical speakers and other operating systems were not verified here. Integration and independent review are tracked separately.

## Design references

[Windows Focus](https://support.microsoft.com/en-gb/windows/experience/focus-stay-on-task-without-distractions-in-windows) informed the single session across layouts. [Scrivener targets](https://www.literatureandlatte.com/blog/track-statistics-and-targets-in-your-scrivener-projects) informed the distinction between a working goal and longer-term progress. The implementation follows the platform guidance on [user-selected files](https://developer.mozilla.org/en-US/docs/Web/API/File_API/Using_files_from_web_applications), [playback promises](https://developer.mozilla.org/en-US/docs/Web/API/HTMLMediaElement/play), [audio analysis](https://developer.mozilla.org/en-US/docs/Web/API/Web_Audio_API/Visualizations_with_Web_Audio_API) and [stopping motion](https://www.w3.org/WAI/WCAG22/Understanding/pause-stop-hide.html). No third-party artwork, music or fonts are bundled.
