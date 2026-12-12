# Clipboard recovery, independent review 8

**Fail** for PR #56 at `26e506d` against `51ef470`. All four original round-seven reproductions passed. Two blockers and one major remain. Release requires no blockers and a score of at least 9.5 in every category.

| Category | Overall | Knowledge | Office |
|---|---:|---:|---:|
| A Correctness | 8.4 | 8.6 | 8.9 |
| B Parity | 8.8 | 9.0 | 9.0 |
| C Guardrails and security | 7.7 | 8.0 | 9.3 |
| D Data safety and sync | 8.0 | 8.1 | 8.7 |
| E UX and accessibility | 8.9 | 9.1 | 9.2 |
| F Code quality and tests | 9.2 | 9.3 | 9.3 |

## Findings

Paths are relative to `apps/desktop/src`.

1. **Blocker — changing format bypasses FIFO ownership checks.** Start a queue with a foreign `peer-B/doc-fsrs` quote carrying the local key `ye2022stochastic`, followed by a local quote. Switch Obsidian to bulleted while the first item is on the clipboard. Paste the unchanged clipboard into a new note containing private commentary. After reload, the local `itemNotes` response for `default/doc-fsrs` included the entire note. Switching bulleted to plain before pasting into Writer Pro likewise saved no passage metadata and credited one local paper. Both queues stayed at index zero. `clip_stack_view.ts:76–82,509` changes the format without changing the clipboard. `main_clip_stack.ts:388–400` compares pasted bytes to newly formatted text, so the unchecked paste reaches `local_api_core.ts:81–83` or `office_writer.ts:630`. Preserve the source and format of the actual clipboard write. Verify against that snapshot, guard matching text even after a setting changes, and advance only on a successful insertion for the same queue item.

2. **Blocker — exporting from empty Trash includes the live library.** In the three-pane layout, Trash showed zero papers and zero collections. Folio tools → Export annotations (JSON) immediately downloaded all six live papers including a private review comment. Annotation report also offered six papers and showed that comment. `library_tree_ui.ts:91–96` delegates Trash to a separate view. The underlying `filteredDocs` still contains live records (`qiqqa_library.ts:169–197`). `zotero_layout_ui.ts:281–283,303,310` uses that list. The classic paths share the fallback at `qiqqa_library.ts:486–487` and `qiqqa_library_toolbar.ts:231`. Disable both annotation actions in Trash or explicitly resolve its own selection. Ignore stale live-library checks there.

3. **Major — an erased highlight returns in exported text.** Highlight a passage in Reader, erase the only mark, confirm “Deleted highlight” and immediately export that checked paper. JSON had an empty highlights array but retained the passage in notes. Markdown included the erased text. `main_actions.ts:410–411` adds a text mirror. Erasure at `qiqqa_reader_highlights.ts:90–95` removes only the structured mark. The new JSON export always includes the mirror (`main_actions.ts:390–392`), and the report revives it after the last deletion (`qiqqa_annotation_report.ts:295–296,342`). Track generated mirrors by annotation ID and retire them with their marks. Preserve independent notes. Cover single and last-mark erasure in both exports.

## Verification

Node 22 passed 47/47 serial tests across clip core, merge, canvas drops and Office citations. Production Chrome passed all seven supplied checks and three of seven additional probes. The four failures above cover both format changes, empty Trash and erasure. Reader retained all four case-sensitive units after reload and folded one genuine repeat. Unchanged-format paste respected cancellation and attribution. Writer and mixed canvas drops survived source checks. Filtered Markdown, Word XML, checked and filtered JSON, desktop save cancellation and an empty report behaved as expected.

Tests used disposable profiles, synthetic data, in-memory clipboard events, simulated desktop IPC and the pinned localhost production bundle. No physical clipboard, user library, public network, native executable, build or full suite.
