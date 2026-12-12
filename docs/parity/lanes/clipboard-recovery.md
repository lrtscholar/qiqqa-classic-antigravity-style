# Clipboard Stack recovery for 2.1

Base `51ef470`, the commit used for v2.1.0-rc.1. This release fix is independent of Research Studio.

## Reproduction and scope

The first test in `apps/desktop/e2e/clipboard_candidate.spec.ts` failed on the candidate in a disposable Chrome profile on Windows. One window pinned a passage and saved a note. A second window which had previously opened an empty stack could overwrite both when it received a new copy. The first window saw only the second copy on reload. No production library was involved. This demonstrates a shared storage problem in the frontend. A native two-window reproduction remains unverified.

## Coverage

| Work | State | Files in apps/desktop/src |
| --- | --- | --- |
| Preserve other writers' changes, recheck capacity and pins, keep conflicting drafts, reject stale deletes, undo without replacing later edits | Implemented | `clip_stack_core.ts`, `clip_stack_merge.ts`, `clip_stack_store.ts`, `clip_stack_view.ts`, `clip_stack_list.ts`, `clip_stack_picker.ts` |
| Acknowledge a cancelable capture only after a complete device-local save. Keep pending copies across interruptions. Let the reader choose retry or confirm discard. Offer the sender its fallback on refusal. | Implemented | `main_clip_stack.ts`, `clip_stack_store.ts`, `local_store.ts`, `native_close.ts`, `styles/clip_stack.css` |
| Keep distinct annotations, crops, pages and libraries separate. Preserve comments beyond 2,000 characters. Decline an unsupported or oversized image. | Implemented | `main_clip_stack.ts`, `clip_stack_core.ts` |
| Serialize backup restores with the clip writer and reject conflicts | Implemented | `clip_stack_restore.ts`, `local_revision_lock.ts`, `studio_vault.ts`, `studio_vault_backups.ts` |

The same-origin writer uses an IndexedDB transaction and Web Locks where supported. The database stores a digest with timing metadata. Each pending excerpt uses its own `folio_clip_pending/` key outside backup and sync. Only the saved stack belongs to the Vault. Someone with access to the local browser profile can read the local stack and pending copies. The recovery queue cannot reconstruct data already overwritten before this change.

## Verification

- `tests/unit/clip_stack_merge.test.ts` covers conflict handling, undo, distinct annotations, restore receipts and backup exclusion.
- `e2e/clipboard_candidate.spec.ts`, `e2e/clipboard_conflicts.spec.ts` and `e2e/clipboard.spec.ts` passed 24/24 with the novice and low-vision profiles in local Chrome. The tests cover shared copies, missing browser events and locks, closing while a lock is held, storage refusal, undo, selection, rich annotations, keyboard recovery and discard. System clipboard assertions normalize Windows line endings.
- TypeScript, Vite production build and npm licenses passed. The production shell core was 448.62 kB. No dependencies, Rust, tags or versions changed.
- Concurrent local runs hit existing Journal Radar performance limits during parallel builds. The original timing thresholds are unchanged.
- All 913 unit tests passed with one Node 22 test worker. The Journal Radar 95th percentile was 4.5 ms. Longest slice was 6.6 ms. First keystrokes after opening and syncing took 0.035 ms and 0.032 ms.
- A fresh independent review and the full CI matrix are required before release approval.

## First review repairs through `1b5c635`

The [first independent review](judge-clipboard-recovery-r1.md) reproduced five blockers and four majors. Its lowest score was 5.5 for data safety. A new independent pass is required.

- `clip_stack_restore.ts`, `studio_vault*.ts` and the backup tests now protect writes made during failed restore. A differing backup is preserved when the local stack already exists. A stale startup snapshot cannot silently replace local captures.
- `clip_stack_capture.ts` validates locators and image envelopes. The list, core and view preserve distinct sources and multiline notes. References and filters distinguish identical paper IDs in different libraries. Undo reconciles pages and annotation identities.
- `clip_stack_settings.ts` applies a device-local pause before waiting for a writer. The switch shows a retry action on failure, including after restarting. A private pause is excluded from the vault. An immediate paste can advance a newly started queue.
- `main_tab_reader.ts`, `qiqqa_reader.ts` and `research_bus.ts` confine delayed flashes to the intended paper and primary pane and respect reduced motion.

TypeScript, Vite (450.68 kB shell core), npm license checks (55 packages) and 919/919 unit tests passed locally. Production Chrome passed 68/68 cases across Mateo and Arthur in `clipboard`, `clipboard_candidate`, `clipboard_conflicts`, `clipboard_recovery`, `reader_v2` and `v11`. These include an interrupted mocked desktop restore, cross-window edits, a second page with the same number, tag-only edits and a refused setting write followed by a reload. No active user library or native two-window test was used.

## Round 2 follow-up

[Review 2](judge-clipboard-recovery-r2.md) found four blockers and four majors at `03ef023`. Its A–F scores were 7.6, 8.1, 7.3, 6.0, 8.5 and 8.6. The following changes await independent re-review.

- `studio_vault_backups.ts` compares against the state at confirmation. `studio_vault_sync.ts` rechecks suites, deletions and backup needs inside the clipboard writer. Tests hold the desktop backup read and hydration writer open during an edit.
- `copy_text.ts`, `reader_copy.ts`, `reader_clip_events.ts` and the Reader handlers distinguish explicit Add from automatic capture. A native copy has one owner. Stamp highlights with annotation ID and bounds. Set the event result after the complete save and keep the sender's alternative action available on refusal.
- `clip_stack_capture.ts` and `clip_stack_core.ts` preserve existing image bytes and validate PNG, JPEG and WebP frames for new clips. Camera and equation dialogs verify browser decoding before capture. A failed preview still allows a text copy.
- `main_clip_stack.ts`, `knowledge_clip_targets.ts` and `knowledge_types.ts` verify library ownership before appending to a literature note or attaching a card link. Keep uncertain passages separate and report failed writes.

Production build (452.45 kB shell core), typecheck, npm license check and 921/921 serial unit tests passed. Chrome passed 84/84 checks for Mateo and Arthur on `c5043ff`, across the six suites above plus `clipboard_reader`. These cover both capture switches off, direct highlights, duplicate filtering off, rejected saves and decoder errors, unpadded legacy images, bad image frames and same-ID papers in separate libraries.

A separate Windows Tauri/WebView2 check passed using the same production assets and the release branch shell built locally with two hidden windows, a temporary application ID and a new isolated profile. The second window opened its empty stack first. The first saved a passage and used the pin and note buttons, then the peer saved another. After six simultaneous captures per window, both saw all 14 entries and zero pending. Reload showed the pin and annotation intact. The harness sent synthetic cancelable events and used no real clipboard, library or installer. Neither window reported an exception or external web resource.

## Third and fourth repair rounds

The [third review](judge-clipboard-recovery-r3.md) failed with five blockers at `ec33370`. The [fourth review](judge-clipboard-recovery-r4.md) retested all six third-round reproductions successfully. It found a separate blocker, three major findings and a selection race in a test. This branch is still under independent review.

- Recovery and privacy. `studio_vault_sync.ts`, the restore and Knowledge writers, and the new desktop backup command preserve the latest device state before replacing suites. The opt-out is enforced before reading backups. Stale confirmations stop without applying the restore. Temporary captures remain local.
- Clipboard and Notes. [Knowledge transfer ledger](clipboard-knowledge.md) covers conflict recovery and attribution. Distinct images, equation case, table cell boundaries, separate keys and peer edits survive joining, deduplication and undo. Late formula recognition leaves typed LaTeX alone.
- Literature notes. `knowledge_actions.ts` and `knowledge_clip_targets.ts` record the exact generated source prefix. Manual refresh and highlighting only replace that known prefix. A changed or legacy header is preserved for review. All appended passages and personal text remain in place. Citekey changes use the Clipboard and Knowledge writers. Neither the cited passage nor the author's discussion is an input to the rename.
- Source ownership. `knowledge_md_frontmatter.ts` limits links to the current library and the papers known at capture. Preview, outgoing links, graph, library counts and the local read API use this scope. Unknown or conflicting owners cannot become links through a reused key. The Reader test selects and dispatches in one browser action.

The release worktree passed workspace fmt, strict Clippy, 451 Rust tests and cargo-deny licenses after the native backup changes. TypeScript, production Vite (454.44 kB shell core), 55 permissive shipped npm packages and 938/938 serial unit tests passed at `f871113`. A prior run under load missed the Journal Radar median timing limit. The rerun used the original threshold. Immediately before projecting source ownership into the library counters and read API, production Chrome passed 112/112 checks across Mateo and Arthur for Clipboard, Reader v2 and v11. On that build two hidden Windows WebViews again preserved 14 passages, the pin and the annotation across reload. They also verified an exact round trip of the local pre-restore copy, the recovery list and unchanged live data. Disposable profiles, synthetic text and simulated on-page copies only. No real clipboard, user library, installer or macOS runtime was used.

## Scoped annotation exports and review repairs

The Annotation Report now sends the exact rendered selection to Markdown and Word. Both exclude hidden abstracts, hidden annotation tags and unrelated papers. A canceled save or an empty result leaves the clipboard alone. The viewer counts visible highlights once even when the legacy margin list mirrors them. Publish opens the same report options. Library and three-pane JSON export use checked papers or the current view and return a JSON file of annotation data. Save uses the desktop file dialog or browser download. The report never replaces the current Word draft.

- Implementation spans `qiqqa_annotation_report.ts`, `main_actions.ts`, `main_publish_view.ts`, `main_workspace.ts`, and Library export menus.
- Regression coverage in `e2e/annotation_exports.spec.ts` reads Markdown, Word XML and JSON, and simulates cancel and accept on desktop. `e2e/clipboard_recovery.spec.ts` checks separate case-sensitive captures on one page.
- The production web build passed all seven targeted checks in the novice profile. This included mixed clipboard ownership, cancellation, and canvas drags. Desktop file dialogs were simulated. Fixtures used no real library or OS clipboard.
