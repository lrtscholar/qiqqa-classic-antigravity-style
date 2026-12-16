# Independent Research Focus review, round 6

| Category | Score / 10 |
| --- | ---: |
| A Correctness | 9.1 |
| B Lane promises | 9.3 |
| C Guardrails and security | 9.8 |
| D Data safety and sync | 8.2 |
| E UX and accessibility | 9.3 |
| F Code quality and tests | 9.5 |

**Fail. One blocker and two major findings.** Reviewed `debd1830` against `58e3b46` and the Focus ledger, including `327c083` and `aa4b466`. Paths below are relative to `apps/desktop/src`.

1. **Blocker — switching Markdown views silently erases a note saved by another window.** In A, send a note with Alt+N and focus its Markdown editor. In B, import a Markdown file through Notes. Wait for the import confirmation, then edit A’s original body. I checked storage after the edit and found both notes. Clicking Split in A deleted the imported text, which remained missing after reload. I reproduced this with B creating a Zettel too. A second Alt+N capture survived the same sequence. At `knowledge_state.ts:105–117,202–225`, only transactional saves advance the revision. The Markdown writer then gives its stale view the new revision after updating just one note. At `knowledge_obsidian_wiring.ts:89–95,207–214,789–803`, creation and import retain the old revision, and Split writes the whole stale view. Save the mode against the latest state under the shared writer. Give every data mutation a checked revision and never advance an older view’s revision without reconciling the whole view. Test both cases through reload.

2. **Major — Retry confirmation recreates a deleted board row, even in another database.** Deny only the Home write that clears the Quick Capture pending marker. After the task and board row persist, restore writes. In B, delete the row in the Notion table and select another database. In A, click Retry confirmation. The same row ID reappeared in the newly selected database and survived reload. Leaving the original database selected also resurrected the row. `quick_capture.ts:270–283` distinguishes the retries in the label but passes just an ID. `focus_tasks.ts:15–28` calls the board writer again, and `knowledge_actions.ts:380–405` inserts missing rows into the active database. Persist the original destination and confirmation state. A confirmation retry should verify the existing Home task and original row under the shared lock, reporting a conflict on removal or change.

3. **Major — Shuffle loses rejected task and parking drafts.** I denied a Home task save and a parked thought save separately. Both inputs retained their text after the errors. Restoring access and clicking Shuffle emptied both fields. Neither string existed in storage. The warning at `local_store.ts:91` mentions losing changes when closing the app. `qiqqa_start_hub.ts:92–98,205–209,337–348,445–474` rebuilds the card inputs without preserving these drafts. Keep the text and task options in this window across redraws. Clear only a confirmed submission or explicit discard. Extend the failed-add test to shuffle before retrying.

**Round 5 recheck.** All eight original reproductions passed. Pin and redraw preserved pending and rejected Markdown through the next keystroke. Competing board memos and titles required review of a third version. Shuffle preserved a task after a rejected deletion. Activity-only retry after citekey insertion did not duplicate a note. Home and Clipboard Stack reported denied transfers correctly. Two windows produced one parked conversion and one completion award. Live + Anki worked without a redraw. Filtered bookmarks clipped the displayed quote.

**Verification.** All 117 targeted Node 22 checks passed. All 54 pinned Focus, concurrency, Home Windows and Home cases passed directly through Playwright in disposable offline Chrome contexts on the production preview. Additional probes confirmed the findings, a single deadline across the palette, task and status bar, reset without credit, and the correct seven-day bar and heatmap date after simulated overnight sleep. I inspected running Web Audio graphs for all five sounds, including nonzero local music buffers and released contexts. No build, native WebView or physical audio test.
