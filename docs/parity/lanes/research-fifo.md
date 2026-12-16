# Research Studio paste queue and Stack drops

This port adapts the fixes for clipboard review 7 findings 1, 3 and 4 to Research Studio at `d50af81`. It keeps Studio's document bindings, per-library files, note source rules and writing history.

- A match against the current queue head reserves the paste before the large-text shortcut can treat it as ordinary typing. The destination can still cancel the paste or its beforeinput event. The queue moves only after an edit to the actual target. A successful queue write precedes copying the next clip.
- Stack drags use the same source and PDF checks as the picker. The window file handler ignores nonfile drops. Writer and Quick Word refuse stale or foreign paper references. A verified transfer keeps the captured passage separate from its generated citation. Writer's undo and redo retain that distinction.
- The vault editor can keep foreign passages as protected text. The split note and memo fields cannot store these ranges. They direct unverified citation-like text to the scoped note or row action and continue to accept ordinary prose.
- Canvas text cards retain their source library, paper ID, citekey and PDF locator. Both creation and rendering check Studio's note index and PDF availability. A bare document ID on an older text card cannot establish ownership. The text remains readable without a source button.

## Focused verification

Node 22 passed 57 serial tests across `knowledge_purge_drop`, `clip_stack_core`, `research_writing_history`, `research_writing_origins`, `research_writing_scope` and `vite_layers`. All seven canvas and purge cases passed again with malformed PDF identity coverage.

Five targeted `Stack transfer` cases in `e2e/clipboard_knowledge.spec.ts` passed in Chrome on the Mateo profile using Vite development mode at `127.0.0.1:45797`. They exercised a private note and the local item-notes response after reload, actual drag gestures, canceled and refused queue entries, Writer undo and redo, saved Quick Word markers, split notes and a mixed-source board.

The checks used synthetic data, an in-memory clipboard and a simulated local read request. This lane did not run a full typecheck, production build or native executable.

## Round eight, queue format changes

The Stack now keeps the text, format, separator and original clip sources of successful writes in the window that made them. It compares a paste event with those writes, allowing for Windows line endings. Format changes affect the next copy. A matching older paste still receives the original source checks. Only a successful insertion of the current queue item from a confirmed queue write can advance it. Canceling or changing the queue, editing the clip, undoing a deletion or copying a selection cannot turn another write into an automatic queue step.

This is session memory only. No background clipboard reads, image payloads or additional persisted records are used. A bounded list covers up to 16 recent distinct outputs and one million text characters, always keeping the current write. An app restart, another window or an older clipboard history entry outside this list has no corresponding in-memory source snapshot.

All 33 serial Node tests passed across `clip_stack_output`, `clip_stack_core`, `clip_stack_merge` and `vite_layers`. Three Chrome cases passed on the Mateo profile with the development server at `127.0.0.1:45797`. A foreign Obsidian copy stayed protected after switching to bullets. The next clip used bullets. Writer rejected the foreign source after switching to plain text and retained the local reference across undo, redo and reload. A stopped queue and a manual copy of the same clip preserved private note text without advancing. The clipboard was simulated and the local notes request returned no private commentary.

## Round nine, active queue across windows

The window limit above now applies to past writes only. The active queue carries its original format, a fresh revision, checksums for the normalized text and the source and a confirmation flag. It stores no duplicate passage, document title, image or clipboard history. Stopping or finishing the queue removes its receipt.

A second window can reconstruct the active copy from the shared clip, including after a reload or a format change. It must match the regenerated text and the source before using a paper link. A missing or damaged confirmation protects matching text without granting a link or advancing. When two windows accept the same paste, the Stack writer checks the revision under its existing lock so only one window can issue the next copy. Canceled input and refused destinations leave the queue in place.

All 37 focused Node tests passed across `clip_stack_output`, `clip_stack_core`, `clip_stack_merge` and `vite_layers`. Four two-window Chrome cases passed in `e2e/clipboard_knowledge.spec.ts` using the Mateo profile and Vite development server on port 45797. Obsidian and bulleted transfers kept private commentary out of the local notes response, a legacy queue held its position and Writer advanced only after an accepted insertion. The tests used synthetic data and mocked clipboard and local request handlers.

## Round ten, failed writes and delayed edits

A queue action saves and verifies its intended copy before contacting the clipboard. Until a replacement succeeds, the shared receipt also retains the preceding revision and checksum. Either value remains protected in a second window. A rejected write or an unconfirmed save offers **Retry copy** in the original output format. Successful confirmation removes the preceding checksum. A failed reservation leaves the clipboard untouched.

The paste handler reads saved provenance even when a local setting is waiting to save. Conflicting evidence limits attribution. Queue actions serialize across windows with Web Locks where available, without holding the Stack writer through a permission prompt. The writer still rechecks the current head under its lock before advancing.

All 40 focused serial Node tests passed across `clip_stack_output`, `clip_stack_core`, `clip_stack_merge` and `vite_layers`. All 12 targeted Mateo Chrome cases passed on the development server at `127.0.0.1:45797`. They covered a held writer, quota and silent storage refusal, failed confirmation, denied manual and automatic replacement, retry and peer edits in Notes and Writer. Private commentary stayed out of the simulated item-notes response. The checks used synthetic records, simulated clipboard events and local API requests. No application build was run.
