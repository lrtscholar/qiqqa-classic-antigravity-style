# Clipboard Recovery independent review 10

**Fail** for standalone PR #56 at `9ca5f4f` against `51ef470`. Two blockers remain. Passing requires zero blockers and at least 9.5 in each category.

| Category | Score |
|---|---:|
| A Correctness | 8.9 |
| B Parity | 9.2 |
| C Guardrails and security | 8.5 |
| D Data safety and sync | 8.3 |
| E UX and accessibility | 9.2 |
| F Code quality and tests | 9.3 |

## Findings

Paths are relative to `apps/desktop/src` unless specified. I used the two-window setup in `../e2e/clipboard_knowledge.spec.ts:576–619`. B creates an ordinary Markdown note containing “Private commentary”. A queues an Obsidian quote from `peer-B/doc-fsrs` with the local key `ye2022stochastic`, followed by a local quote. B pastes the current clipboard text. **In all four probes**, after reload the simulated `itemNotes` request for `default/doc-fsrs` returned the whole note, including the commentary. None used clipboard history.

1. **Blocker — a pending edit in B hides a confirmed queue.** Delay B’s request for the Stack writer before acquisition while changing its format to bullets. Start the queue in A. I verified B’s own storage contained the confirmed Obsidian receipt at index zero before pasting. Release B’s writer after paste. The edit masks incoming storage events and prevents a fresh read (`clip_stack_store.ts:53–55,116–118,180–189`). The paste handler sees no matching output, bypasses the refusal and lets the browser insert the key (`main_clip_stack.ts:98–101,404–411`). The unscoped note then matches by key (`local_api_core.ts:78–83`).

   Read committed queue provenance independently of pending UI edits at paste time. Check both the persisted and in-flight outputs, refusing ambiguous links. Retain the locked revision check before advancing. Test a queued peer edit with a confirmed foreign paste into Notes and Writer.

2. **Blocker — starting or changing the queue can leave the actual clipboard text unprotected.** With only A’s Stack save throwing `QuotaExceededError`, Start still announced “clip 1 of 2 is on the clipboard” while shared storage showed a null queue. Holding the Stack lock through paste and then releasing it reproduced this even without storage failure. Separately, start normally, wait for confirmation, then reject Next’s clipboard write with `NotAllowedError`. The error appeared, but the shared queue already pointed at the unconfirmed second clip. The clipboard still contained the first, foreign quote.

   `clip_stack_view.ts:541–555` starts copying without awaiting the commit. `main_clip_stack.ts:392–400,596–599` reports clipboard success independently of shared persistence. `clip_stack_output.ts:50–65,129–135` only protects the current shared head in a fresh peer. Persist and verify a pending receipt before writing text. Preserve protection for the prior clipboard digest until replacement succeeds, including during automatic advancement (`clip_stack_store.ts:231–238`). On refusal retain a safe retry state and suppress success. Cover held locks, quota refusal and denied replacement.

## Verification

The three original round-nine reproductions cleared under their original conditions. Confirmed peer pastes, format changes, cancellation, legacy queues, Writer attribution and mixed canvas drag passed. Fresh JSON and Markdown exports included unopened and updated independent notes while excluding suppressed and unselected content. Failed or mismatched reads stopped export, retry worked and listener cleanup passed (`main_doc_detail.ts:20–53`, `native_annotation_notes.ts:49–86`, `main_workspace.ts:256–283`, `../e2e/annotation_exports.spec.ts:231–249`).

Node 22 passed 61/61 serial tests covering Stack output, core, merge, Office citations, native notes and Reader annotations. Production Chrome passed 22/22 supplied cases. Four additional privacy assertions failed as described above. Checks used disposable profiles on localhost port 45828, synthetic data, in-memory clipboard events and simulated desktop IPC. No system clipboard, live library, native executable, build or full suite.
