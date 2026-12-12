# Independent Research Focus review, round 5

| Category | Score / 10 |
| --- | ---: |
| A Correctness | 8.8 |
| B Lane promises | 9.3 |
| C Guardrails and security | 9.8 |
| D Data safety and sync | 7.8 |
| E UX and accessibility | 9.1 |
| F Code quality and tests | 9.3 |

**Fail. Two blockers.** Reviewed `f0f2859b` against `58e3b46` and the Focus ledger. Paths are relative to `apps/desktop/src`. Findings include existing behavior on integrated transfer paths.

1. **Blocker — a redraw silently destroys Markdown edits.** At `knowledge_obsidian_wiring.ts:321–324,598–606` and `knowledge_state.ts:150–158,193–198`, hold the `folio-home-knowledge-writes` lock, replace body A with B, click Pin, then release. Storage contained B while the remounted editor displayed A. Typing “!” saved A! over B, confirmed after reload. No conflict appeared. With a denied write instead, Pin followed by typing in the old body also removed B from recovery. Render pending text by note ID, track each editor’s actual displayed base, and retain failed drafts until confirmed save or explicit resolution. Test both sequences.

2. **Blocker — two board drawers silently overwrite the same memo.** `knowledge_state.ts:216–221,280–296` updates the row and revision underneath an active editor. `knowledge_notion_peek.ts:65–70` copies the stale textarea into that refreshed row on change. I opened the same captured task in two windows, typed different memos, blurred B and verified its saved text. Blurring A then erased B without warning, including after reload. Compare the original field inside the shared writer, update by row ID and offer both versions on conflict. Cover title edits too.

3. **Major — a failed deletion takes effect during Shuffle.** At `qiqqa_start_hub.ts:507–511,201–204`, deny writes to `folio_home_hub_v10`, delete a task, restore writes and shuffle the quote. The task stayed visible and stored after the error, then disappeared permanently after Shuffle. The failed handler mutated the shared Home object. Stage changes separately or discard that object on failure. Test an unrelated save after rejection.

4. **Major — “Retry activity only” creates another note.** At `quick_capture.ts:169–177,258–274`, deny `folio_focus_productivity_v10`, send an Alt+N note, use Insert citekey, restore storage and click the unchanged retry button. I found two notes and two points. The picker bypasses the input listener and the retry lookup uses edited text. Keep a separate retry action tied to the confirmed transfer and original day. Make every edit update the send label.

5. **Major — transfer confirmations can still be false.** With `folio_knowledge_suites_v1` writes denied, Home’s Clip to Note and Clipboard Stack’s Obsidian, Anki and Notion actions all announced success. No destination survived reload. `knowledge_legacy_bridge.ts:242–254` and `knowledge_clip_targets.ts:39,65,84,120,170–173` ignore save failures. `main_tab_start.ts:168–172` and `main_clip_stack.ts:410–417,449–451,503–507` trust their results. Use the shared writer and publish state, counts and confirmations only after durable success. Test each denied path.

6. **Major — stale Home actions duplicate work.** At `qiqqa_start_hub.ts:364–390,494–504`, moving the same parked thought from two open Home windows created two tasks before the second removal failed. Checking one task in both windows raised activity from one to three to five points. `qiqqa_start_hub_state.ts:248` accepts an already applied change. Deduplicate moves by parked ID and award points only for a confirmed open-to-done transition.

7. **Major — the live preview’s + Anki button does nothing.** At `knowledge_obsidian_wiring.ts:258–266,608–618`, typing a claim callout recreates the preview and rebinds only checkboxes. Clicking + Anki produced zero cards. Pinning to redraw restored both the failure message under quota and successful capture once allowed. Delegate promotion clicks from the preview and test immediately after editing.

8. **Minor — filtering bookmarks clips the wrong quote.** `qiqqa_start_hub_cards.ts:60–64` renders the filtered list while `qiqqa_start_hub.ts:226–229` uses the full list. Bookmarking a nonfirst quote, filtering and clipping saved Feynman while the card showed the Analytical Engine quote. Pass the displayed quote ID to the handler.

**Verification.** All 126 targeted Node 22 checks passed. I ran the 33 pinned Focus, concurrency and Home cases directly through Playwright in isolated offline Chrome contexts on the production preview. All passed. These covered prior fixes including simultaneous captures with and without Web Locks, board retries, scratchpad and goal conflicts, both charts, equation and Copilot failures, project notes and cards, timer continuity and opt-in music. Separate probes confirmed the findings and the same deadline through the palette, task and status bar. Browser clocks simulated sleep. I traced ink and Vault handling in code. No build, native WebView or physical audio test.
