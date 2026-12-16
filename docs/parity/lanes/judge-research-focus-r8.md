# Independent Research Focus review, round 8

| Category | Score / 10 |
| --- | ---: |
| A Correctness | 9.0 |
| B Lane promises | 9.2 |
| C Guardrails and security | 9.8 |
| D Data safety and sync | 8.2 |
| E UX and accessibility | 9.3 |
| F Code quality and tests | 9.4 |

**Fail. One blocker and four major findings.** I reviewed `79d22be` against `58e3b46` and the Focus ledger. Source paths are relative to `apps/desktop/src`.

1. **Blocker — a stale board cell silently erases a confirmed edit.** Twice in fresh, unmodified Chrome contexts I added a row via Alt+N → Add to Home and board. A typed in Target Venue and stayed focused. B entered a different venue and blurred. I verified B’s value in storage in both windows while A’s input still showed its own draft. Blurring A replaced B’s value without a warning or conflict panel. Reload confirmed the loss. `knowledge_state.ts:476–481,540–560` updates the focused editor’s objects and saved snapshot while deferring its visible refresh. `knowledge_notion_wiring.ts:243–270` protects titles separately but uses that advanced snapshot for ordinary cells. Capture the value each field displayed, compare it to the locked row and offer both versions on conflict. Add a two-window test for a non-title cell.

2. **Major — concurrent timer settings can reverse mute, and delayed cleanup can cancel a new timer.** I scheduled daily-goal and volume changes together using the actual form and slider events. Without delaying storage, one field was lost in 4/60 trials with Web Locks and 30/30 with Web Locks disabled. Both windows agreed on the stale result. With locks disabled, I stalled A’s preference write for 1.8 seconds. B saved volume zero and its running graph reached zero gain. A’s unrelated daily goal then restored 28% volume and gain 0.098. In a separate simulated deadline test, a two-second stall in A’s timer cleanup let B start a five-minute break. A then erased that confirmed deadline through reload. `focus_panel.ts:269–279` relies on Web Locks alone where available. `focus_clock.ts:176–178,263–265` separates the read or comparison from the write. Use the shared IndexedDB transaction and revision receipt pattern for timer changes, preferences and completion, including when Web Locks exist.

3. **Major — an untouched Studio dialog bypasses the Focus close veto.** I denied scratchpad writes, clicked Done and opened Studio → Add task without editing the form. Dispatching close to both registered callbacks through the simulated bridge produced the Focus warning and a `plugin:window|destroy` request. `focus_draft_guard.ts:35–39,87–91` vetoes its own event. `research_dialogs.ts:135–142` returns for a pristine form. Each listener independently requests destruction unless vetoed in `apps/desktop/node_modules/@tauri-apps/api/window.js:2032–2037`. Use one close decision across active editors. Test all callbacks together. Actual native enforcement remains unverified.

4. **Major — Knowledge Quick Capture can send a task to an unseen database.** A selected Kanban Task, typed while viewing Publications and retained focus. B selected Experiments. A still showed Publications before and after pressing Enter. The input cleared and reload showed the only row in Experiments. `knowledge_productivity_suites.ts:174–195` retains text and kind. `knowledge_actions.ts:393–396` chooses the latest global database for this path. Bind the displayed database ID to the draft and retry. Ask for a new destination if it disappears.

5. **Major — a failed Knowledge toolbar capture disappears on reload.** I denied only Knowledge writes. The toolbar reported the failed save and kept the text. Reload raised no prompt and returned an empty input and no note. The simulated desktop bridge also had no close listener. `knowledge_productivity_suites.ts:174–205` keeps this draft in memory outside the protected editors in `focus_draft_guard.ts:8–25` and `knowledge_state.ts:471–475`. Protect the exact pending or failed version until saved or discarded.

## Verification and limits

All 84 targeted Arthur low-vision cases passed serially on the pinned offline Chrome preview across Focus, concurrency, recovery, Home, Home Windows and Knowledge. All four round-seven regressions passed, including the 1.6-second board stall, separate close decisions, durable activity retries and Daily counts focus. The additional probes above used disposable contexts. I also verified one deadline across the palette, task goal and status bar, reset without credit, four nonempty looping buffers, both hum oscillators, zero gain and closed contexts. Chrome was muted. I did not build, test a physical audio device, run an installed WebView or run the full suite.
