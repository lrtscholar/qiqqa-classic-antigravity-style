# Clipboard Recovery independent review 13

| Category | Score |
|---|---:|
| A Correctness | 9.3 |
| B Workflow parity | 9.4 |
| C Guardrails and security | 9.0 |
| D Data safety and sync | 9.0 |
| E UX and accessibility | 9.6 |
| F Code quality and tests | 9.4 |

**Hold** for standalone PR #56 at `73488b2` against `51ef470`. Both round 12 reproductions passed. Two adjacent transfer paths still associate a private note with an unrelated paper. Paths below are relative to `apps/desktop/src`.

1. **Blocker. Dragging selected preview text bypasses source verification.** I opened an ordinary Markdown note containing only “Private commentary” and the Stack side by side. I selected the foreign `peer-B/doc-fsrs` excerpt in Obsidian format, then selected the full text of the visible preview at `clip_stack_view.ts:262`. I dragged the selection into the note with real Chrome pointer events. Chrome supplied only `text/html` and `text/plain`. Neither dragstart nor drop was canceled. The note received `[[@ye2022stochastic]]` via `insertFromDrop`. After saving and reloading, a simulated local `itemNotes` request for `default/doc-fsrs` returned the entire private note.

   `clip_stack_list.ts:345–354` sets the custom clip MIME type only within the card list. `main_clip_stack.ts:494–518` ignores the preview’s native drop without this type. At dragstart, recognize Stack text selections, including text-node targets, using `clip_stack_view.ts:67–85`. Route complete and partial selections through verified or literal handling, or cancel unsafe text drags with a clear direction to use the handle or Copy. Avoid treating a fragment as a whole clip. Test native dragging from both previews with a live DOM range. In my check I held the first selected text rectangle for 350 ms, moved to the editor in 14 steps and then moved three more pixels before releasing.

2. **Blocker. Cut from Clip text loses the protection applied on Copy.** I captured a `default/doc-asreview` quote containing the literal token `[@ye2022stochastic]` and selected the entire Clip text field at `clip_stack_list.ts:129`. A bubbling, cancelable DOM Copy created one receipt. The same Cut event created zero. I used the selected text as the browser fallback for the uncanceled Cut and simulated deletion in the field. I closed the sender, restarted the receiver, pasted into its private note, waited for the save, reloaded and queried `itemNotes(default/doc-fsrs)`. Only the Cut case returned the complete note.

   `main_clip_stack.ts:314–323,714–715` protects selected editor text on Copy but only invalidates queue advancement on Cut. Protect Cut text without authorizing a paper or advancing the queue. Keep the original selection intact on reservation failure. If safe deletion with undo is unavailable, block the unsafe Cut with a clear Copy alternative. Test a literal reference in both editable text and annotation fields, and ordinary text and refusal paths.

In both cases `local_api_core.ts:78–83` legitimately recognizes the resulting ordinary note as citing the unrelated paper. Fix source handling before insertion.

## Checks

- 33/33 focused Node 22.24.0 tests passed in `clip_stack_selection`, `clip_stack_output` and `clip_stack_receipt`. Git diff checks passed.
- I used the supplied production build at `50cc212`. Only tests and documentation changed between that build and this review. The previous two-window probe passed for full native preview Copy, per-card Copy and a local quote containing another paper’s key. No page errors were observed.
- Disposable Chrome profiles, sample data, memory-only clipboard simulation and simulated local IPC. The drag used native browser drag and drop. The Cut check exercised DOM listeners and simulated browser fallback. I did not exercise a physical shortcut, OS clipboard, native shell, real library, live network or full suite. This report covers the standalone branch only.
