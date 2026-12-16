# Clipboard Recovery independent review 15

| Category | Score | Evidence |
|---|---:|---|
| A Correctness | 9.8 | Both previous loss cases preserve every character and the local paper association after reload. |
| B Workflow parity | 9.7 | Dropping inserts at a point. Ordinary Paste can still replace a selection. |
| C Guardrails and security | 9.8 | The change reuses existing source checks and introduces no new dependency, network path or clipboard read. |
| D Data safety and sync | 9.8 | Reference validation, length checks, text insertion and Office attribution agree on the same range. Detached destinations are rejected. |
| E UX and accessibility | 9.6 | An unavailable pointer location triggers an append notice. A stale rich editor gets actionable guidance. Keyboard Paste is intact. |
| F Code quality and tests | 9.7 | Narrow helper, genuine pointer regressions and post-reload assertions. The longest changed TS file has 845 lines. |

**Pass** for the standalone Clipboard Recovery changes in PR #56 through `50dd19f`. Zero blockers, majors or minors found. This review covers `5f1f201..50dd19f` and the surrounding transfer paths. Product fix `c8a46a7` and regression tests `abb1a42`. Paths below are relative to `apps/desktop`.

## Findings and disposition

1. **Closed, round 14 blocker.** `src/clip_stack_list.ts:22–39` checks that the caret belongs to the receiving field and is within its bounds. A missing or unsuitable point appends at the end. `src/main_clip_stack.ts:593–613` resolves the position for the actual drop event. Lines 116–140 use a collapsed range even if a beforeinput listener selects everything. They preserve the same offsets in Office insertion metadata. The tests at `e2e/clipboard_selection.spec.ts:359–398` deliberately leave an inactive select-all or precede the handle drag with a refused and canceled gesture. Both assert the entire note after reload, the correct note ID and Markdown on the intended paper, and an empty result on the unrelated paper.
2. **Verified adjacent behaviors.** The Paste path at `src/main_clip_stack.ts:521–538` passes no drop caret and advances a queue only after a successful insertion. Lines 142–164 collapse the selection inside a connected, focused rich editor and refuse a stale target. The independent tests at `e2e/clipboard_selection.spec.ts:400–456` cover intentional replacement and controlled input and rich-text caret fallbacks. I found no open correction to request.

## Verification and limits

- I ran 65 serial tests on Node 22.24.0 across `clip_stack_selection`, `clip_stack_output`, `clip_stack_receipt`, `office_clip_citations` and `clip_stack_merge`. All passed. The diff check was clean.
- I also ran 125 in-memory probes against the actual insertion and ownership functions extracted from the pinned source, with real caret, note-check and Office helpers. These covered 115 control and attribution cases and 10 rich-editor cases, including re-selection during beforeinput, cancellation, detachment, maximum length, foreign keys, an incomplete citation at the caret, legacy API fallback and a selection that failed to collapse. All passed.
- I inspected the integration runner’s `cb131pw.log` against the corresponding standalone tests. The isolated Mateo Chrome run reported 8/8 passes, including all four new tests. I did not independently launch Chrome, run an application build, exercise a native webview or Undo, use a system clipboard or real library, or run the full suite. The Research Studio port has its own protected-text behavior and is outside this score.
