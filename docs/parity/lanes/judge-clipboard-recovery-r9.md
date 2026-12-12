# Clipboard Recovery independent review 9

**Fail** for standalone PR #56 at `558a264` against `51ef470`. One blocker and one major remain. Passing requires zero blockers and at least 9.5 in every category.

| Category | Score |
|---|---:|
| A Correctness | 8.7 |
| B Parity | 9.0 |
| C Guardrails and security | 8.4 |
| D Data safety and sync | 8.2 |
| E UX and accessibility | 9.1 |
| F Code quality and tests | 9.2 |

## Findings

Paths are relative to `apps/desktop/src` except where indicated.

1. **Blocker — an active FIFO paste in a second window exposes commentary under the wrong paper.** Open two windows on the same profile. In B, create an ordinary Markdown note containing “Private commentary”. In A, start an Obsidian queue with a foreign `peer-B/doc-fsrs` quote carrying the local key `ye2022stochastic`, then a local quote. In B, the Stack explicitly said clip 1 of 2 was on the clipboard and would advance on paste (`clip_stack_view.ts:170`). Paste A’s exact text into B without changing the format. After reload, the simulated local `itemNotes` request for `default/doc-fsrs` returned the entire note, including the commentary. The queue stayed at index zero.

   The same-window fix replaced the shared head check at `26e506d` with a window-local lookup (`main_clip_stack.ts:228,397–406`, `clip_stack_output.ts:35–40,78–80`). B skips the ownership check at `main_clip_stack.ts:98–101` and `local_api_core.ts:81–83` links the unscoped note by key. The ledger acknowledges the window limit. This reproduces on the current shared queue without replaying history. Share a confirmed queue receipt containing the original format, source identity, queue revision and normalized text digest. Guard matching pastes in every window, including when confirmation is unavailable. Advance only after successful insertion against the same confirmed revision. Test two windows, both formats and refusal.

2. **Major — fresh native exports silently omit independent notes.** Using the supplied simulated desktop library with an independent note and a suppressed note, select the paper directly after startup. JSON returned zero notes and Markdown omitted “My own note”. No detail read occurred. Open that paper in Reader once and repeat. JSON contained one note and Markdown included it. The suppressed note stayed hidden. `main_doc_detail.ts:18–21,24–37` treats an unfilled Reader cache as empty. Both `main_actions.ts:383–399` and `main_workspace.ts:356–364` use it synchronously. The previous native report read database annotations (`crates/folio-app/src/engine_research.rs:310–318`, repo root). Fetch annotations for the exact selected IDs before freezing either export, apply mirror and privacy filters, and surface any failed reads. Test unopened and previously opened papers together.

3. **Minor — the production desktop fixture lacks listener cleanup.** All export assertions passed, then `apps/desktop/e2e/annotation_exports.spec.ts:223–227,279` failed on undefined `unregisterListener`. Supplying `__TAURI_EVENT_PLUGIN_INTERNALS__.unregisterListener` in an external test copy made the case pass. Add this mock to the fixture.

## Verification

All original round-eight symptoms cleared. Same-window format changes preserved refusal, Writer attribution and queue progression. Classic and three-pane Trash blocked both actions despite checked papers. Single, partial and last-mark erasure passed JSON and Markdown checks including reload. Filtered Word XML, desktop cancellation, manual copies and mixed canvas drag also passed.

Node 22 passed 55/55 serial tests covering Stack output, core, merge, Office citations, native notes and Reader annotations. Production Chrome passed 13/14 supplied checks before the fixture correction. Two additional probes reproduced findings 1 and 2. Tests used disposable profiles on localhost port 45815, synthetic data, in-memory clipboard events and simulated desktop IPC. No physical clipboard, live library, native executable, build or full suite.
