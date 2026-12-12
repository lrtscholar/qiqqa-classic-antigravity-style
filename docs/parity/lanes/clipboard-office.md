# Clipboard transfers to Word, Writer Pro and Sheet

Release repair for PR #56 on Windows, based on `1a6187c`. The shared locks are in `c6cac2f`, the Office changes and tests in `b255aef` and a comment placement fix in `20764d6`. The release integration also uses the asynchronous rename contract from `0ccaa69`. Independent review is pending.

## Reproduction

Two tabs opened before either edited the Word document. The first exported a passage and added its own text in Word. The second could read the added text from shared storage. Exporting another passage from that tab replaced the first passage and the edit with an older in-memory copy. The original production Chrome reproduction failed at `1a6187c` and passed with the repair.

## What changed

| Area | Status | Implementation |
| --- | --- | --- |
| Word, Writer Pro and Sheet rows | Implemented | `main_clip_stack.ts`, `main_actions.ts`, `office_clip_target.ts` and `app_state.ts` read the receiving record inside its writer. Sheet names are allocated there. A transfer verifies the exact saved bytes before it opens the destination or announces success. A refusal keeps clips selected for retry. |
| Repeated edits, delayed saves and citekey changes | Implemented | `office_store_lock.ts`, `office_file.ts`, `office_documents.ts`, `office_state.ts`, `main_shortcuts.ts` and `main_workspace.ts` compare the displayed version against storage. Other windows' appended Word blocks, manuscript paragraphs and additional sheets survive further typing. Writer exports preserve trailing spaces, line breaks and unrelated Office data. |
| Draft recovery | Implemented | The editor panes, `academic_office_and_stats_lab.ts`, `office_writer.ts` and `styles/studio.css` offer retry, a single-suite Vault download and confirmed discard. A late desktop calculation cannot replace a newer cell input or detached pane. |
| Library export menu | Implemented | `main_tab_library.ts`, `office_docx.ts` and `office_xlsx.ts` generate standalone reference and evidence files. The former menu actions reset the open documents to templates. Downloaded spreadsheet fields are literal text. |

Each destination queues edits in window order and uses the existing IndexedDB writer plus Web Locks where available. Receipts contain a digest and time. The receiving files retain their existing storage keys. The release integration wires the same writers into Vault restore and Writer Pro citekey changes. The Sheet formula bar saves typed input before Apply. Apply still recalculates the workbook.

Conflicting edits remain in memory in the current window. A normal close warns while work is pending. A crash or forced close can still lose a draft that never reached storage. On a conflict, download the draft before discarding it. Writer Pro shares a Vault entry with Calc, Slides and PRISMA, so its recovery file includes those sections. An editor that was already open can show its original view until remounted. No change recovers text lost before this repair.

## Verification

- Node 22 typecheck and production Vite passed on Windows. Shell core was 470.13 kB. The license check passed for all 55 shipped npm packages. No new dependencies, syncable storage keys, Rust changes or version changes.
- All 946 serial unit tests passed at `20764d6`. The eight cases in `tests/unit/clipboard_office.test.ts` cover coalesced writes, conflict and retry handling, legacy documents, invalid records, silent and thrown storage refusal, whitespace, peer edits and the generated Office archives.
- Production Chrome passed 38/38 checks serially on `127.0.0.1:45778`, with Mateo and Arthur. This includes five existing Writer, Calc, reviewer, meta-analysis and Gioia checks per profile from `e2e/office_review.spec.ts`.
- `e2e/clipboard_office.spec.ts` covers two-window edits with and without Web Locks and storage events, simultaneous exports, pinned clips, refused transfers, remounts, keyboard recovery, a mocked desktop calculation and both Library downloads.
- All browser checks use disposable Chrome profiles on localhost with synthetic passages. No system clipboard or user library was used. A native multi-window Office run and platform-specific downloads remain unverified.

## Round six, Office attribution and plain Word text

Finding 4 and the Word portion of finding 5 were reproduced with a foreign capture carrying the active library's document ID and key. In Writer Pro that key credited a local author. A later Sniffer rename also changed the quote, an email address and a longer key. In Word, plain joined values such as `> 5 mg/L` and `- 3.15` lost the signs.

- Word and Writer Pro now distinguish quoted text from the source label generated for it. A label stays linked only while its library, unique document and unique key agree. Editing the label retires its old link. Edits around it, appends from other windows and confirmed key changes preserve the link. Plain joined text reaches Word as a paragraph with its original characters and line breaks.
- The same rules apply to the Stack pane and picker, Writer preview, installed styles, DOCX, FODT, Typst, Markdown, LaTeX, Writer to Word, Word's CSL preview and InCite's used-paper filter. Native Word saves containing protected text format only verified citations on a detached copy. The draft keeps the original tags. A note or memo caret that cannot retain source scope directs unverified citation-like content to the Obsidian note or Notion row action. Ordinary prose can still be inserted.
- Older documents without saved origins cannot identify the original library of an ordinary unquoted, typed key. Quoted passages remain literal. An invalid range or changed tag falls back to text. This round did not attempt to reconstruct provenance lost in earlier versions.

### Focused verification

Node 22 typecheck and the production build passed on Windows. Shell core was 479.63 kB. All 93 serial checks passed across `office_clip_citations`, `clipboard_office`, `office_v2_parity`, `research_bus_core`, `clip_stack_core`, `vite_layers`, `html_safety`, `desktop_calls` and `fix_round1_f3`. The 13 new cases include a same-text replacement during a peer append, a reused key and real archive inspection.

Production Chrome passed 10/10 serial checks across the two profiles, including both reruns after using the overflow menu for InCite, on `127.0.0.1:45786` with Mateo and Arthur. `e2e/office_clip_citations.spec.ts` checks the Sniffer workflow, exact saved text after reload, downloads, caret handling and the native save payload. Profiles and papers were synthetic. The system clipboard was stubbed. Desktop IPC for Word save was simulated, so this run did not verify a native DOCX file on disk.

## Round seven, paste queue and drag gestures

Findings 1, 3 and 4 are covered by `e40526a`. A paste matching the queue head now goes to the event's actual editor through the same source checks and Writer origin tracking used by the Stack picker. The queue waits for an actual text change. A cancellation, an ownership warning or a missing editable target leaves the head alone. A confirmed queue write precedes copying the next clip.

A Stack drag into Writer now carries the captured source and only verified generated tags can create citations. Notes use the same refusal as the picker when a direct insertion would lose source scope. The global file importer leaves nonfile drops alone. A canvas clip keeps the originating library, document ID and key separate from its local paper button. The button requires a unique, matching paper even when the board reopens. Older text cards without those details stay readable but cannot establish a paper link.

Node 22 typecheck and 36 serial tests passed across `knowledge_purge_drop`, `clip_stack_core`, `office_clip_citations` and `vite_layers`. Chrome passed 6/6 checks across Mateo and Arthur using the Vite development server at `127.0.0.1:45786`. The three new `clipboard_knowledge.spec.ts` cases exercise mixed drags, canceled paste and beforeinput events, queue progression, Writer metadata, saved canvas links and a simulated local item-notes request after reload. They use synthetic libraries and an in-memory clipboard. This check did not build the app or run a native executable.

## Round eight, queue format changes

The Stack now keeps the text, format, separator and original clip sources of successful writes in the window that made them. It compares a paste event with those writes, allowing for Windows line endings. Format changes affect the next copy. A matching older paste still receives the original source checks. Only a successful insertion of the current queue item from a confirmed queue write can advance it. Canceling or changing the queue, editing the clip, undoing a deletion or copying a selection cannot turn another write into an automatic queue step.

This is session memory only. No background clipboard reads, image payloads or additional persisted records are used. A bounded list covers up to 16 recent distinct outputs and one million text characters, always keeping the current write. An app restart, another window or an older clipboard history entry outside this list has no corresponding in-memory source snapshot.

All 32 serial Node tests passed across `clip_stack_output`, `clip_stack_core`, `clip_stack_merge` and `vite_layers`. Three Mateo Chrome cases passed on the development server at `127.0.0.1:45786`. Switching Obsidian to bullets preserved the foreign-source refusal and the queue head. Private commentary stayed out of the local item-notes response after reload. Writer retained the original bulleted text and counted zero linked sources after switching to plain text. The next queued clip used plain text. A stopped queue and a manually copied selection remained protected. Browser checks used simulated clipboard text, synthetic data and a simulated local request. No application build was run.

## Round nine, active queue across windows

The window limit above now applies to past writes only. The active queue carries its original format, a fresh revision, checksums for the normalized text and the source and a confirmation flag. It stores no duplicate passage, document title, image or clipboard history. Stopping or finishing the queue removes its receipt.

A second window can reconstruct the active copy from the shared clip, including after a reload or a format change. It must match the regenerated text and the source before using a paper link. A missing or damaged confirmation protects matching text without granting a link or advancing. When two windows accept the same paste, the Stack writer checks the revision under its existing lock so only one window can issue the next copy. Canceled input and refused destinations leave the queue in place.

All 36 focused Node tests passed across `clip_stack_output`, `clip_stack_core`, `clip_stack_merge` and `vite_layers`. Eight targeted Mateo Chrome cases in `e2e/clipboard_knowledge.spec.ts` passed with the development server at `127.0.0.1:45786`. Five two-window cases cover unchanged Obsidian, a format change and reload, a legacy queue, canceled and accepted local Writer edits and a foreign Writer insertion with no local citation. The private note stayed out of the local item-notes response. Three same-window cases rechecked format changes, a stopped queue and a manual selection copy. Tests used synthetic data, mocked clipboards and simulated local requests. No application build was run.

## Round ten, failed writes and delayed edits

A queue action saves and verifies its intended copy before contacting the clipboard. Until a replacement succeeds, the shared receipt also retains the preceding revision and checksum. Either value remains protected in a second window. A rejected write or an unconfirmed save offers **Retry copy** in the original output format. Successful confirmation removes the preceding checksum. A failed reservation leaves the clipboard untouched.

The paste handler reads saved provenance even when a local setting is waiting to save. Conflicting evidence limits attribution. Queue actions serialize across windows with Web Locks where available, without holding the Stack writer through a permission prompt. The writer still rechecks the current head under its lock before advancing.

All 39 focused serial Node tests passed across `clip_stack_output`, `clip_stack_core`, `clip_stack_merge` and `vite_layers`. All 14 targeted Mateo Chrome cases passed against the development server at `127.0.0.1:45786`. The first session timed out during startup before the first case reached the Stack. That case passed on repeat with the stopped-queue check. Tests covered a held writer, quota and silent storage refusal, failed confirmation, denied manual and automatic replacement, retry and peer edits in Notes and Writer. Private commentary stayed out of the simulated item-notes response. Checks used synthetic records, simulated clipboard events and local API requests. No application build was run.

## Round eleven, current output and reviewed retries

[Review 11](judge-clipboard-recovery-r11.md) reproduced an incorrect paper link in a peer's private note and two unusable Retry actions. The changes in `c8706be` and the checks beginning at `5f32494` address both findings. Independent review remains pending.

- **Current output.** Pane, picker, collection and queue copies reserve device-local fingerprints before replacing the clipboard. An unsuccessful reservation leaves the prior Stack output alone. While a write awaits permission or confirmation, matching text cannot authorize a paper or advance the queue. Stop, manual or automatic Finish, edits and removals preserve the source check. A verified replacement retires the previous fingerprints.
- **Ownership.** `clip_stack_receipt.ts` uses the local store outside backup and sync. It records a revision, format, status and salted checksums. It stores no copied text, source names, paper IDs, notes or images. The paste handler checks the event text against the saved clips before granting a paper link. A missing or ambiguous source leaves Writer text literal. Where a direct Notes paste could create an unverified link, Folio directs the reader to the scoped Stack export.
- **Review and Retry.** The queue shows the proposed formatted text and keeps the original output format on Retry. The Stack writer compares the reviewed position and head with the saved clips. Successful retries get a fresh revision. Another intervening edit stops the write and leaves the clipboard untouched. Asynchronous copies serialize separately from the Stack writer, including in peers without Web Locks.

### Verification and limits

At `4091849`, Node 22 passed 123/123 targeted tests serially, including the nine new `clip_stack_receipt` cases. The other checks covered the Stack, Knowledge, Office citations, local storage, markup safety, error handling and Vite layers. A targeted TypeScript pass found no diagnostics in the seven changed production modules.

On the development server at `127.0.0.1:45861`, muted Chrome passed 31/31 checks with isolated Mateo profiles. The 17 existing transfer and FIFO cases ran at `c8706be` before extracting their helpers into `e2e/clipboard_transfer.ts`. All 14 new cases in `e2e/clipboard_output.spec.ts` passed at `4091849`. All four wrong-paper scenarios left private commentary out of the simulated item-notes response after reload. Both Retry actions matched the reviewed text. Additional checks included a deleted source, keyboard picker, collection, storage failures, pending edits and a peer without Web Locks or storage events.

These checks used synthetic clips, simulated clipboard events, in-memory text and mocked local IPC. They did not use an OS clipboard, a live library, a native executable, a build or a full suite. The device check covers the current Stack output and uncertain replacements. It cannot recover the origin of arbitrary old clipboard history or identify edits made outside Folio. The checksums do not authenticate a modified local profile.

## Round twelve, preview selections and quoted references

[Review 12](judge-clipboard-recovery-r12.md) cleared the round eleven reproductions and found two more ways an unrelated paper could acquire a private note. The standalone changes in `be0fa40` and `1b4797c` address both findings. Independent review is pending.

- **Copying visible text.** The Stack checks the actual selection before a queue update can redraw the pane. A complete match to the formatted preview or queued review retains its displayed sources. A fragment or a selection across several excerpts gets a device fingerprint without a source. These manual copies cannot add a clip to the collection or advance the queue. If storage refuses the check, the handler cancels the unguarded copy. If the event does not accept the expected text, the previous output stays protected.
- **Pasting into notes.** An ordinary Markdown field cannot distinguish quoted references from authored ones after saving. The Stack verifies the owner and exact rendering, then renders the same evidence without the generated source keys. A reference still present in the quote, annotation or visible metadata prompts the reader to use the scoped Obsidian or Notion action. A fragment cannot complete a key at the caret. Ordinary text, verified source labels and separately authored citations remain usable. Writer Pro retains literal passages and links only a verified generated tag.

### Verification and limits

Node 22 passed 144/144 focused serial checks across the Stack, Knowledge, Office, local storage, markup, error handling and Vite layers. The new tests in `50cc212` cover all nine formats, grouped excerpts, metadata, caret boundaries, storage refusal, deletion, a restarted peer and a manual copy identical to the queue head.

Muted production Chrome passed 12/12 cases in `e2e/clipboard_selection.spec.ts` with one isolated Mateo worker at `127.0.0.1:45888`. The tests at `2fbc84e` ran against the supplied production build of `50cc212`. Only test files changed between those revisions. Complete, partial, queued and Collection Mode copies left the private note out of the unrelated paper’s simulated `itemNotes` response after reload. The quotation and annotation cases also passed. The scoped export retained the quoted token and credited only its source. A separate note kept a genuine authored citation and its generated label. Writer credited just the intended paper. Storage and event refusal both retained the earlier output check.

Tests used synthetic records, DOM ranges, simulated copy and paste events, in-memory clipboard text and simulated local IPC. They did not exercise a physical copy shortcut, the OS clipboard, a native app, a live library or a full suite. These results cover standalone PR #56. Editors that save protected text ranges in Research Studio use a different insertion policy.

## Round thirteen, selected text drags and Cut

[Review 13](judge-clipboard-recovery-r13.md) cleared both previous reproductions. It found additional wrong-paper associations after a native text drag and a Cut from the clip editor. The standalone changes begin at `dc7ab35`. Independent review is pending.

- **Dragging a selection.** A selected range can start on a text node or extend across the Stack boundary. The Stack cancels unscoped text drags from either preview and suggests Copy or the clip handle. A marker permits moving selected draft text within its editor while keeping the gesture out of other editors. The handle still transfers the selected cards and their source records. If a webview refuses or drops either payload, `fc9e32a` cancels the gesture and suggests Copy.
- **Cutting a draft.** Before allowing the browser to cut, the Stack reserves a fingerprint of the selected text without granting it a paper link. Native editing retains control of deletion and Undo. Only the matching deletion confirms the replacement. An interrupted cut keeps both possible values protected. A failed reservation cancels the cut and leaves the original selection intact.
- **Recovering after interruptions.** Ten unacknowledged native events could previously prevent even a healthy button copy. In `c45a24d` the limit still protects native event storage. The clip’s Copy button can now replace that output after a verified write. A rejected retry retains all previous checks.

### Verification and limits

At `b9ed991`, Node 22 passed 114/114 serial checks covering selections, outputs, receipts, Stack storage and merging, Office citations, local storage, markup, error handling and Vite layers. Tests include a refused cut with an active queue, ten interrupted events followed by a rejected and then successful retry, and silent, thrown or partial transfer failures. An in-memory probe of the card list handler reproduced a missing source type and an uncaught refusal before the fix. Both gestures canceled afterward, with the two original types retained for a successful drag.

Muted Chrome passed 12/12 `Stack gesture` cases in `e2e/clipboard_selection.spec.ts` on the supplied production build of `26753c6` at `127.0.0.1:45888`, with one isolated Mateo worker. Pointer drags from full, partial and queued DOM ranges were canceled. A real handle drag credited the intended paper. The draft Copy, Cut and annotation cases left private commentary out of the unrelated paper’s simulated `itemNotes` response after reload. Ordinary text, interrupted deletion, mixed selections, local editor moves and two kinds of storage refusal were also checked.

That browser run preceded the two subsequent safeguards for repeated interruptions and refused card payloads. Those received focused Node checks here. The browser used real pointer events for preview and handle drags. Cut, the resulting edit, clipboard text, draft-local drag events and IPC were simulated. This run did not exercise native Undo, the OS clipboard, a native app, a live library or a full suite.

## Round fourteen, dropping onto an inactive selection

[Review 14](judge-clipboard-recovery-r14.md) cleared both round thirteen issues. A valid card drop could still replace an inactive selection in an existing note, including a word selected by an earlier canceled gesture.

In `c8a46a7`, drops use the pointer position inside the receiving editor. An input or textarea uses the same collapsed offset for the reference check, length limit, insertion and Office attribution. A rich editor receives a collapsed DOM selection and refuses a stale or unfocused destination. When the webview cannot locate a point inside the field, the Stack appends and explains where it inserted the text. Paste still replaces a deliberately selected passage.

At `abb1a42`, Node 22 passed 55/55 serial checks across Stack selections, receipts and outputs, Office citations and Vite layers. The new cases cover zero and interior offsets, missing or invalid positions, the legacy rich-text API and an unrelated editor’s coordinates. Four browser cases in `e2e/clipboard_selection.spec.ts` cover an inactive select-all, a canceled preview drag, intentional Paste replacement and input and rich-text fallback. The two real handle cases check the complete saved note and its paper association after reload. This lane did not run a browser, build or full suite for this round. Browser verification and independent review remain pending.
