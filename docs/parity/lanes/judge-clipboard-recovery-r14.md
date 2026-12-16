# Clipboard Recovery independent review 14

| Category | Score |
|---|---:|
| A Correctness | 9.2 |
| B Workflow parity | 9.3 |
| C Guardrails and security | 9.7 |
| D Data safety and sync | 8.9 |
| E UX and accessibility | 9.4 |
| F Code quality and tests | 9.5 |

**Hold** on standalone PR #56 at `5f1f201`. Both round 13 issues passed their original checks. I found one blocker in the destination of a valid card drag. Paths below are relative to `apps/desktop`.

1. **Blocker. A card drop can silently overwrite a note, including text left selected by an earlier canceled drag.** In production Chrome I saved a Markdown note containing “Confidential R14” and prepared the local and foreign Obsidian clips from `e2e/clipboard_transfer.ts`. With the note and Stack side by side, I pressed Ctrl+A inside `#obs-md-textarea`, focused `#cs-format`, then dragged the local clip’s handle into the empty area three quarters down the note. Before the drop, the inactive note still had a text selection from 0 to 16. The drop removed all 16 characters. After the autosave and reload only the local excerpt and its generated citation remained.

   I also reproduced this without selecting anything in the note. I tried dragging a foreign handle and then dragged the foreign preview’s selected text into the note with a real pointer. The first drop was refused and the second drag was canceled. The note still contained the original text, but Chrome left its final word selected, from 13 to 16. Choosing the local clip and dropping its handle onto the note removed “R14”. The saved note began with “Confidential ” followed directly by the excerpt. The local paper link was correct.

   `src/main_clip_stack.ts:574–594` cancels browser insertion and passes the target to `insertIntoField` without a drop position. Lines 109–125 focus the target and replace the remembered `selectionStart…selectionEnd` range. A drop into blank space does not express intent to replace the old selection. Resolve an insertion point for drops and use a collapsed range for both reference checks and insertion. When pointer positioning is unavailable, insert at the end of the remembered selection or refuse with guidance. Preserve intentional selection replacement on Paste. Check the remembered contenteditable range at lines 134–145 too. Extend the real-handle case at `e2e/clipboard_selection.spec.ts:321` with an inactive select-all and with the preceding canceled preview gesture. Assert the complete note and the intended citation after reload.

## Checks

- Node 22.24.0 passed all 37 targeted tests in `clip_stack_selection`, `clip_stack_output` and `clip_stack_receipt`. The diff check from `73488b2` was clean.
- In isolated production Chrome, `src/main_clip_stack.ts:533–555` canceled a selected preview drag on a real text node. A foreign handle could not link the private note. A successful local handle retained both transfer types. The live list handler at `src/clip_stack_list.ts:368–383` canceled silent refusal, thrown refusal, plain-text-only acceptance and removal of the source during the second write. All four left an empty transfer.
- Simulated Cut and matching deletion in each of Clip text and annotation produced a confirmed receipt without a source. Pasting the literal key into a private note after restart left the unrelated paper’s simulated `itemNotes` empty. Ten interrupted Cuts retained ten receipts and the eleventh was refused. Rejected Copy preserved all ten. Successful retry left one confirmed receipt with ten alternative digests. The private note again remained unrelated after reload.

I used disposable Chrome profiles, sample records, in-memory clipboard text, synthetic Cut events and simulated local IPC. I did not use a real clipboard or library, exercise native Undo, build the app, run the full suite or judge the separate Research Studio branch.
