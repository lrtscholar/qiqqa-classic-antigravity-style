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
