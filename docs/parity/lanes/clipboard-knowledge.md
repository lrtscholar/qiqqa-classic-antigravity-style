# Clipboard exports to Knowledge

Release branch `codex/research-clipnotes`, code and tests at `9f16dee`, based on `1cade7e`. This change addresses [round three](judge-clipboard-recovery-r3.md) findings 2 and 6. Both reproductions passed locally. Independent re-review is pending.

## Saved writing

All three export destinations now reread the Knowledge suite under the same writer as the Markdown editor, Notion memo drawer, split-pane note editor, Home board sync, imports and other Knowledge edits. `knowledge_store_lock.ts` queues jobs in window order. The shared IndexedDB transaction also works without Web Locks. Its receipt contains a digest and time. `knowledge_state.ts` checks the original bytes again immediately before saving.

`knowledge_changes.ts` compares the displayed and edited values with the latest saved records by ID. The merge and split-pane checks adapt existing Folio Studio work from `25e8a16`. A conflict keeps the saved text in place. `knowledge_text_drafts.ts` retains the typed text in the window for retry or recovery as a new unlinked note. The split-pane editor offers a separate copy on failure. A normal close warns while an edit is pending. A forced close or crash can lose a draft that has never reached storage. No change recovers paragraphs already overwritten in an older build.

## Source ownership

`main_clip_stack.ts` checks the library, unique document ID and supplied citation key for every selected clip before grouping. `knowledge_clip_targets.ts` appends only to an unambiguous literature note for a single verified paper. Mixed and unattributed selections go into an excerpt collection. A mixed deck keeps card links only for individually verified sources. Existing paragraphs, including Markdown trailing spaces and line breaks, survive appends. A missing or ambiguous memo target refuses the transfer.

## Verification

- TypeScript and the Vite production build passed with Node 22 on Windows. Shell core measured 453.12 kB. No dependency changes.
- 166 of 166 targeted unit tests passed serially. The 24 files included `clipboard_knowledge.test.ts`, the Knowledge suite tests, Home sync, corrupt storage, split-workspace state, Zotero import and frontend guardrails.
- 26 of 26 production Chrome tests passed serially at `127.0.0.1:45767` across Mateo and Arthur. Each profile ran eight `clipboard_knowledge.spec.ts` tests, four `knowledge.spec.ts` tests and the same-ID cross-library case from `clipboard_reader.spec.ts`.
- The tests covered missing and late notifications, simultaneous writers without Web Locks, a blocked writer, retained cursor selection, same-field conflicts, split-pane recovery, a delayed Notion chooser, Anki exports, mixed attribution, quota refusal and retry. They used disposable browser profiles and synthetic captures. No live library, external service or system clipboard was used.
- This pass excluded native WebView verification, the full CI matrix and the separate unified backup changes.
