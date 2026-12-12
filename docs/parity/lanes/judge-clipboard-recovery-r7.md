# Clipboard recovery, independent review 7

**Fail** for PR #56 at `c9525f6` against `51ef470`. The seven exact round-six reproductions passed. Two blockers remain on related paths. Release requires zero blockers and every score at least 9.5.

| Category | Overall | Knowledge | Office |
|---|---:|---:|---:|
| A Correctness | 8.2 | 8.3 | 8.6 |
| B Parity | 8.5 | 8.5 | 8.7 |
| C Guardrails and security | 7.9 | 7.9 | 9.1 |
| D Data safety and sync | 7.5 | 8.0 | 8.5 |
| E UX and accessibility | 8.9 | 9.0 | 9.1 |
| F Code quality and tests | 9.1 | 9.2 | 9.2 |

## Findings

Paths are relative to `apps/desktop/src`. These are gaps in release protection. The case folding and drag behavior also existed on the base.

1. **Blocker — FIFO paste bypasses ownership checks.** Start the Stack queue with a Smith (2020) quote from `peer-B/doc-fsrs`, key `ye2022stochastic`, followed by a local quote. Paste the first item in Obsidian format into an ordinary new note with private commentary. After reload, the local `itemNotes` response for `default/doc-fsrs` contained the entire note. In Writer Pro, a bulleted queue paste saved no passage metadata and credited Ye et al. (2022) with a local reference. Both advanced to the second clip. A separate canceled paste also advanced despite no edit. `main_clip_stack.ts:375–390` recognizes the exact queue head but skips the checks and metadata at lines 91–117. `local_api_core.ts:78–83` falls back to key matching. `office_writer.ts:626–631` receives an ordinary edit. Route recognized in-app queue pastes through the guarded insertion path. Keep the head on refusal or cancellation. Test both destinations after reload.

2. **Blocker — default deduplication discards distinct measurements.** On one Reader page, copy `5 mW`, `5 MW`, `5 mm`, then `5 mM` from synthetic text-layer spans, waiting for each save. All four staged. After reload only `5 mW` and `5 mm` survived, each with one recapture and no recovery copy. Four cancelable clip events also returned accepted. Reader emits ordinary quotes with the same page locator (`reader_copy.ts:100–109`). `clip_stack_capture.ts:15–16` lowercases them. `clip_stack_core.ts:248–275` retains the first text. Preserve case for text, quotes and citations in the shared capture and undo comparison. Retest with genuine repeats and unit symbols.

3. **Major — canvas drag binds a foreign source.** Drag that foreign card to Notes → Open canvas. The saved node acquired `docId: doc-fsrs` and an enabled “Open the source paper” button for the local paper. `clip_stack_list.ts:345–353` provides the clip, but `knowledge_obsidian_canvas.ts:123` and `knowledge_canvas_drop.ts:67–77` match solely by document ID. `knowledge_obsidian_center.ts:163–173` repeats the lookup. Persist source scope and revalidate library, unique document and key before exposing the link.

4. **Major — advertised Writer drop does nothing.** Drag the Stack grip onto Writer Pro. Chrome delivered both clip JSON and plain text to the manuscript textarea. The drop was canceled and the manuscript stayed unchanged. `clip_stack_list.ts:109` advertises this action. `main_native.ts:513–519` cancels even nonfile drops. Handle Stack drops with the same protected insertion and restrict the file handler to files.

## Verification

Node 22 passed 40/40 serial checks across vault hydration, drafts, memo sources, Office citations and local storage. Production Chrome passed 15/15 targeted regressions, including current and legacy Word draft restore with exact previous bytes, foreign and local promotion through Peek, silent storage failures, opt-out after reload, Sniffer and downloads, signed Word evidence, literal Sheet cells, and locked restore controls. The delayed Word hydration test preserved independent imports.

Additional probes used disposable Chrome profiles, the pinned localhost preview, synthetic data and simulated desktop IPC. FIFO used the exact mock clipboard text in a cancelable paste event followed by browser text insertion only when allowed. The local read listener and drag gestures ran in the app. No physical clipboard, external requests, live library, native executable, rebuild or full suite.
