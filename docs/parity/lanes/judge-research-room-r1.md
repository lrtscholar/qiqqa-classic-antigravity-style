# Focus room · independent review 1

| Category | Score |
| --- | ---: |
| A. Correctness | 8.6 |
| B. Parity with the room brief | 9.2 |
| C. Guardrails and security | 9.9 |
| D. Data safety and sync | 8.9 |
| E. UX and accessibility | 8.5 |
| F. Code quality and tests | 9.3 |

**Fail.** Zero blockers, four major findings and two minor findings. Every category must reach 9.5. I reviewed `fa14f5f` against `51ef470`, isolating the room integration with `7149cd0..fa14f5f`. The Zotero matrix has no Focus room row. I used `research-room.md` for parity. Paths below are relative to `apps/desktop/src`.

## Findings

1. **Major. A queued task can replace the goal after completion.** `focus_room.ts:47–60`, `focus_goal.ts:97–108`. In a second tab I held the goal lock, clicked Set goal in Studio, then completed that task on Home before releasing the lock. The completed task overwrote the saved goal. The room reported “Your Home task stays open.” The initial check works for changes before the click. Repeat the ID, text, uniqueness and open-state checks inside the acquired write immediately before saving. On failure restore the saved goal, refresh the picker and preserve any newer edits.

2. **Major. Desktop close hides draft recovery.** `focus_room.ts:178–190`, `native_close.ts:27–32`, `ui_modal.ts:40–46,90–94`. With an unsent Home task, a simulated Tauri close was vetoed. The review mounted behind the native modal. Hit testing Keep editing reached the room and Start retained focus. Escape dismissed the invisible review. A second Escape exited the room. The draft survived. Dismiss the room before showing recovery, guard against delayed focus restoration and test keyboard access to Keep editing and Discard.

3. **Major. Timer and settings failures are invisible.** `focus_panel.ts:304–307,335–363`, `app_state.ts:516–521`. I denied run and preference writes with quota errors. Start, a duration preset, background sound selection and Save settings failed. Only the shell status bar, covered by the dialog, explained why. Check both lock acquisition and the individual write results. Use the room’s live status for failures, retain dirty values and verify retry.

4. **Major. Keyboard selection moves out of view.** `focus_insights.ts:76,124–133`, `styles/focus_room.css:497`. At 768 × 500, selecting the first calendar day, tabbing into the chart from 28 days and pressing End focused a button at y=550–583. At 360 × 420 a completion notice also covered the selection. Scroll keyboard selections and the associated detail into the visible region, allowing space for the sticky notice. Test visibility by hit testing as well as checking focus.

5. **Minor. A playback failure outlives a successful retry.** `focus_panel.ts:401–413`, `focus_room_music.ts:136–141`. After a broken WAV, Next then Play advanced the good WAV’s playhead and the meter responded. The room still said “This file could not play.” Clear the matching playback error on successful start without erasing newer unrelated messages.

6. **Minor. First-run Home can collapse vertically.** `qiqqa_start.ts:257`, `styles/qiqqa_classic.css:1994–2003,2023–2030`. With the welcome choice showing at 360 × 410, the stage height was zero. The footer intercepted clicks on the room launcher. This existing shell constraint affects compact browsers. Allow vertical scrolling around the toolbar and stage or compact the welcome area. The launcher worked at 360 × 560.

## Verification and limits

All five matching room unit tests passed on Node 22. I used serial, muted headless Windows Chrome probes against the pinned production server with disposable storage, blocked external requests and generated WAVs. The original landscapes and Plain mode remained legible. A 180-minute clock, pause and goal matched Home. Across local midnight after the autumn clock change, 7- and 28-day comparisons were correct, undated minutes stayed separate and completion added one minute exactly once. Resizing 1920 → 360 → 1920 preserved the same Home field, text and selection. Seek, resume, repeat, removal, clear, reduced motion and URL release worked. No filename appeared in web storage or external traffic. I used a simulated close bridge and did not test an installed WebView, speakers, other operating systems or the full suite.
