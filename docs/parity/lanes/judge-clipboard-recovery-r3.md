# Clipboard Stack recovery · independent Codex judge · round 3

| Category | Score / 10 |
| --- | ---: |
| A Correctness | 8.0 |
| B Parity | 8.4 |
| C Guardrails and security | 7.6 |
| D Data safety and sync | 6.2 |
| E UX and accessibility | 8.7 |
| F Code quality and tests | 8.8 |

**Fail** at `ec33370` (code through `c5043ff`) against `51ef470`. Five blockers remain. Passing requires 9.5 in each category and zero blockers. Source paths are relative to `apps/desktop/src` unless specified.

1. **Blocker · A failed restore records private copies.** `studio_vault.ts:392–411`, `clip_stack_settings.ts:18–39`, `clip_stack_store.ts:239–252`. Save both switches off. In A restore a unified backup with capture enabled. Hold the mocked desktop save. An ordinary copy in B now creates one pending entry. Reject A’s save. After “Restore undone” and B’s reload the private passage remains in history with both switches off and zero pending. Keep automatic capture paused across windows until restore commits or rolls back. Never use an uncommitted opt-in to stage text.

2. **Blocker · Obsidian export erases saved writing.** `knowledge_clip_targets.ts:29–45`, `knowledge_state.ts:11–12,74–89`. Suppress only knowledge storage events in B. Export a clip from B, append another in A and type a unique paragraph in A’s Markdown editor. Confirm both additions in B’s local storage. Export a third clip from B to that paper. After reload the second excerpt and typed paragraph are gone from storage. Serialize knowledge edits, reread under the lock and append to the latest note. Reject conflicting changes instead of saving a cached suite.

3. **Blocker · The promised backup misses a recent clip.** `studio_vault_backups.ts:71–99,114–116`, `studio_vault.ts:162–170`, repo `crates/folio-app/src/engine_suites.rs:81–111`. Open A’s suite restore confirmation. In B save the first clip and wait for zero pending. Immediately confirm in A, within the 1.2-second autosave delay. The stack became empty. Both mocked desktop saves sent only the empty replacement. Rust backs up only previously stored values, so the passage never reaches the promised backup. Preserve the exact local pre-restore state durably under the writer before replacement. Abort if that fails.

4. **Blocker · Merge silently drops a pinned crop.** `clip_stack_view.ts:195,460–468`, `clip_stack_core.ts:603–629`. Add two distinct canvas PNGs, pin the second, select both and Merge. Reload. Both captions and the pin survive on one row carrying only the first image. The second image is absent from all local storage and Undo is disabled. Preserve both attachments or refuse a lossy merge before removing originals.

5. **Blocker · Distinct equations and tables collapse.** `reader_equation.ts:143–144,164–171`, `clip_stack_core.ts:227–229,247–274`. In one Reader equation crop add `Q = m C`, then `Q = m c`. Both report success. Reload shows only the uppercase formula, one recapture and no pending copy. Table events with first rows `["A B","C"]` and `["A","B C"]` also collapsed. Compare equations and tables by content type and case-sensitive text retaining cell and row boundaries, including during undo.

6. **Major · Unattributed passages inherit a paper.** `main_clip_stack.ts:399–405,463–466`, `knowledge_clip_targets.ts:32–41`. Select a sourced `doc-fsrs` quote and a text-only observation. Obsidian puts both in that paper’s literature note because grouping silently skips the unowned row. Check ownership for every selected clip before grouping. Use an excerpt collection for mixed or unknown origins.

**Checks and limits.** 86/86 targeted Node 22 unit tests passed, including delayed Word hydration. Serial production Chrome ran 50 cases from five clipboard specs in disposable novice and low-vision profiles. 48 passed initially. Novice Reader selection detached and interrupted-copy Retry timed out once each. Both passed three isolated reruns each. The round-two delayed-read repro now rejected the restore and retained the peer clip. Reader opt-out, distinct highlights, refusal feedback, image decoding, legacy bytes and separate libraries passed. Used synthetic events, in-memory clipboard and mocked desktop calls. Excluded native clipboard shortcuts, native runtime, real libraries, builds and full CI. No new dependencies. Longest changed TypeScript file measured 936 lines.