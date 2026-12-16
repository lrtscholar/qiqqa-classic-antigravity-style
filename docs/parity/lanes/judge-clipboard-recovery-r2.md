# Clipboard Stack recovery · independent Codex judge · round 2

| Category | Score / 10 |
| --- | ---: |
| A Correctness | 7.6 |
| B Parity | 8.1 |
| C Guardrails and security | 7.3 |
| D Data safety and sync | 6.0 |
| E UX and accessibility | 8.5 |
| F Code quality and tests | 8.6 |

**Fail** at `03ef023` (code through `1b5c635`) against `51ef470`. Four blockers remain. Passing requires 9.5 in each category and zero blockers. Paths below are relative to `apps/desktop/src`.

1. **Blocker · Reader bypasses opt-out.** `reader_copy.ts:67–75`, `main_clip_stack.ts:247–248,276–324`. Save both switches off. Select a real text span under `#pr-stage` in `doc-fsrs` and dispatch a bubbling copy with that selection. The Reader emits a second, unconditional `folio:clip`. The passage appeared in pending storage immediately and remained in history after reload with both switches false. Mark automatic Reader events and check the capture setting before staging them. Keep explicit Add available.

2. **Blocker · A restore can erase a new peer clip.** `studio_vault_backups.ts:66–82,190`. In Vault & Backup choose Restore now for a suite backup. Delay mocked `read_suite_backup`. In B capture a passage and wait for zero pending. Resolve A’s read with an empty stack and allow the save. The two saved rows, including B’s acknowledged copy, became zero with no recovery entry after reload. Snapshot the baseline at confirmation, before awaiting the read. Reject intervening edits under the writer lock.

3. **Blocker · Late hydration overwrites a Word edit.** `studio_vault_sync.ts:110–138`. In a memory-store harness, time out hydration, then return clips and `folio_word_doc_v8`. Hold the clipboard lock. Save fresh Word text and call `markChanged`. Release the lock. The older Word document replaced that text, both suites were described as untouched, and the next flush requested no backup. Recompute touched keys and backup decisions inside the acquired writer immediately before applying entries.

4. **Blocker · An unrelated save strips a pinned image.** `clip_stack_capture.ts:66–72`, `clip_stack_core.ts:182`, `clip_stack_store.ts:34–40,160`. Seed a pinned legacy image using a 12×12 canvas PNG with trailing base64 padding removed. Chrome decoded it and the base parser accepted this form. Reopen and capture another passage. The first row stayed pinned but its image became null on disk. Normalize decodable legacy encodings. Protect the original bytes if migration fails.

5. **Major · Direct highlights still collapse.** `qiqqa_reader_interactions.ts:220–245`, `reader_copy.ts:32`. Highlight “not” in the header and again in the “memory target” line of `doc-fsrs` page 1 using yellow. Reader showed two annotation IDs. Both events carried only the same page link, leaving one row with one recapture. Include each new annotation’s ID and rectangle.

6. **Major · Obsidian misattributes another library’s passage.** `main_clip_stack.ts:393–399,457`, `knowledge_clip_targets.ts:29–36`. Capture two `doc-fsrs` clips with libraries default and peer-B and distinct citekeys localA and foreignB. Export each separately to Obsidian. Both appended to the localA literature note. Carry library identity into note matching and create a separate note when ownership is ambiguous.

7. **Major · Camera reports a refused save as successful.** `qiqqa_reader_epub.ts:220–228`. Deny pending and stack writes. Add a page 1 camera crop. The event remained uncanceled with zero persisted copies of the crop, yet the status bar said it was added. Check the emission result and offer to save the snapshot on refusal.

8. **Major · Undecodable crops suppress fallback.** `clip_stack_capture.ts:75–84`, `main_clip_stack.ts:280–283,324`. Zero bytes 16–19 of a canvas PNG and re-encode. Chrome rejected decoding, but the event was canceled and persisted. JPEG and WebP shells also passed. Check dimensions and container structure and verify decoding at the sender before acknowledging.

**Checks and limits.** 81/81 targeted unit tests passed, including stale startup protection. Disposable offline Chrome against the pinned production snapshot kept 16/16 simultaneous copies without Web Locks or storage events, a peer pin and note, conflicting draft, two explicit locators, CRLF on tag edits, separate IEEE references, page-specific undo and immediate FIFO advancement. Failed restore rollback, paused capture in a peer, setting retry after reload, interrupted 3,600-character note recovery, 24 px controls and confirmed discard passed. Used synthetic clipboard events, in-memory clipboard, mock desktop calls and a simulated lock and IndexedDB for finding 3. No native runtime, OS clipboard, real library, build or full CI run. No new dependencies. All changed TypeScript files stayed under 1,000 lines.
