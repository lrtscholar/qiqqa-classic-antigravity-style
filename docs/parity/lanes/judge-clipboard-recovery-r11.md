# Clipboard Recovery independent review 11

**Fail** for standalone PR #56 at `09cd963` against `51ef470`. One blocker and one major remain. Passing requires zero blockers and at least 9.5 in each category.

| Category | Score |
|---|---:|
| A Correctness | 9.0 |
| B Parity | 9.3 |
| C Guardrails and security | 8.5 |
| D Data safety and sync | 8.5 |
| E UX and accessibility | 9.1 |
| F Code quality and tests | 9.3 |

## Findings

Paths are relative to `apps/desktop/src`. I used the two-window fixture and simulated local read in `../e2e/clipboard_knowledge.spec.ts:390–450,576–619`.

1. **Blocker — the current Stack copy can still expose private commentary under the wrong paper.** In B, create a Markdown note containing “Private commentary”. In A, capture a foreign quote from `peer-B/doc-fsrs` with the key `ye2022stochastic`, also used by a local paper. Use Obsidian format. Each of these actions independently reproduced the problem.

   - Select only the foreign clip and press **Copy all to clipboard**.
   - Queue the foreign clip then a local clip. Advance to the local clip and manually copy the foreign selection.
   - Start the same queue, deny the replacement write on Next and choose the offered **Stop** action.
   - Queue the local clip first. Advance to the foreign clip and paste into a text field in A so the queue finishes automatically.

   In each case B pasted A’s **current** clipboard contents into the note. After reload, the simulated `itemNotes` request for `default/doc-fsrs` returned the entire note, including “Private commentary” and the foreign quote. No clipboard history or corrupt storage was involved.

   Manual copies use window memory and can invalidate a queue without recording the new shared output (`clip_stack_view.ts:530–532`, `main_clip_stack.ts:392–415`, `clip_stack_store.ts:223–234`). Stop and Finish discard the receipt (`clip_stack_view.ts:564`, `clip_stack_core.ts:944`). Without a matching head, B skips the ownership check (`clip_stack_output.ts:64–69,144–157`, `main_clip_stack.ts:98–101,419–426`). The unscoped note matches by key (`local_api_core.ts:78–83`).

   Keep a device-local digest of the latest Stack output independent of queue progression. Protect both possible values during replacement. Retain protection through Stop, Finish and failed replacement. Treat an unverifiable match as unlinked and ineligible to advance. Add two-window regressions for these paths.

2. **Major — Retry copy cannot recover after an edit.** Deny Next, then edit the pending second clip’s note and save. Retry said “The saved queue has changed” and left the first clip on the clipboard. With no denial, deleting only the second clip while the first was confirmed also left a broken Retry button. The receipt covers the head and the full ID list (`clip_stack_output.ts:20–23,46–57`). Edits invalidate confirmation (`clip_stack_store.ts:168–171`). Retry resubmits obsolete proof (`clip_stack_view.ts:84–90,563`), and a prior digest also prevents restarting until Stop (`clip_stack_view.ts:549–552`). Offer a working action to reserve the reviewed clip afresh while preserving unresolved clipboard protection. Keep the stale-write rejection.

## Verification

All original round-ten reproductions cleared. Pending format edits respected Notes and Writer ownership. Reservation preceded copying under a held lock. Quota and silent refusal left the clipboard unchanged. Failed confirmation surfaced an error. Denied manual and automatic advances protected the prior text until an ordinary retry succeeded (`../e2e/clipboard_knowledge.spec.ts:623–756`, `../e2e/clipboard_recovery.spec.ts:79–120`).

Node 22 passed 107/107 serial tests across Stack, Knowledge, Office, native notes and Vite layers. Production Chrome passed 21/21 supplied cases, including cancellation, legacy queues, mixed canvas drag and native annotation export simulations. Six additional assertions failed as described above. I used disposable Mateo profiles on localhost port 45840, synthetic data, in-memory clipboard events and simulated IPC. No OS clipboard, live library, native executable, build or full suite.
