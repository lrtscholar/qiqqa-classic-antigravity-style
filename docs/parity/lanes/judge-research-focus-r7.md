# Independent Research Focus review, round 7

| Category | Score / 10 |
| --- | ---: |
| A Correctness | 9.0 |
| B Lane promises | 9.4 |
| C Guardrails and security | 9.8 |
| D Data safety and sync | 8.1 |
| E UX and accessibility | 9.3 |
| F Code quality and tests | 9.4 |

**Fail. One blocker, two major findings and one minor finding.** I reviewed `fd187b2` against `58e3b46` and the Focus ledger. Paths below are relative to `apps/desktop/src`.

1. **Blocker — a board view change can erase a confirmed Quick Capture note.** In two Chrome windows, A alternated between Table and Kanban once per trial. I scheduled B’s Alt+N Send for a distinct note 2–5 ms before each view click. With unmodified storage, all 25 sends dismissed the editor and credited 50 points above baseline. Only 24 notes survived reload. I reproduced the sequence deterministically by delaying A’s next Knowledge `setItem` by 1.6 seconds. I read B’s new note from storage after its confirmation. A’s view save then erased it in both windows. The scratchpad retained the last input. `knowledge_actions.ts:358–360,481` uses the shared writer, but `knowledge_notion_wiring.ts:102–107` saves a whole snapshot outside it. The second read at `knowledge_state.ts:145–151` and the write are separate operations. Serialize all competing suite writes, including view changes, under the same exclusive transaction. Apply only the requested change to fresh state. Test concurrent capture and view selection through reload.

2. **Major — closing can discard the only pending scratchpad or goal draft.** I held `folio-focus-quickScratchpad`, typed in Alt+N, clicked Done while it said “Saving” and reloaded. No prompt appeared. Only the old saved text returned. A quota failure showed a warning inside the dialog and retained the draft across Done, but reload still discarded it without a prompt. `quick_capture.ts:16,45–58,78–83` keeps drafts in memory without an unload guard. Goals have a browser guard at `focus_goal.ts:62–80`. With the simulated native bridge, neither failing draft registered a close listener. Adding a Home task draft enabled review of that task alone. Discarding it removed protection while both Focus drafts remained. Extend `home_quick_drafts.ts:30–38,79–107` or share a close guard across these editors. Cover pending, failed and conflicting drafts until saved or explicitly discarded.

3. **Major — direct Home task credits cannot be retried.** I denied only `folio_focus_productivity_v10`, added a Home task and checked it off. A generic storage error appeared. After restoring writes, Quick Capture offered zero retry actions. Reload showed the completed task and zero of three points. `qiqqa_start_hub.ts:440–443,459–460` and `research_dashboard.ts:131–133` ignore the failure returned by `focus_productivity.ts:99–105,195–203`. Preserve a dated, unique pending credit with each confirmed transition and retry only the missing points.

4. **Minor — a remote activity update moves keyboard focus.** I focused the Daily counts table’s scroll region. Another window sent a note. Focus jumped to the heatmap grid’s horizontal scroll region. `focus_panel.ts:223–233` maps every focused descendant except the summary to that region. Restore the actual focused region and its scroll offset after repaint.

## Rechecks and limits

All 134 targeted Node 22 checks and all 68 Arthur low-vision Chrome cases in Focus, Focus concurrency, Home and Home Windows passed against the isolated production preview. The previous reproductions passed, including Markdown imports and Zettels through Split, changed or deleted board rows across database switches, Home-only recovery and reviewed resumption, rejected task and parking drafts through Shuffle, browser and simulated native Home close, and delayed settings saves with volume focus retained.

Additional probes confirmed the same deadline through the palette, task and status bar, reset without credit, zero gain for all five sounds, nonempty looping buffers, the two oscillators and closed audio contexts. I used disposable offline contexts, simulated clocks and the test bridge. I did not build, run the full suite, exercise a native WebView or listen through physical audio devices.
