# Clipboard recovery, independent review 5

**Fail** at `f871113` against `51ef470`. Four blockers remain, including one inherited Word export defect. The gate requires zero blockers and at least 9.5 in every category.

| Category | Score / 10 |
|---|---:|
| A Correctness | 7.9 |
| B Parity | 8.6 |
| C Guardrails and security | 7.5 |
| D Data safety and sync | 6.7 |
| E UX and accessibility | 8.8 |
| F Code quality and tests | 8.8 |

## Reproduced findings

Paths are relative to `apps/desktop/src`. A and B denote separate windows sharing a disposable browser context.

1. **Blocker — recovery copies permanently misattribute foreign excerpts.** Export a `peer-B` clip with the default library's `doc-fsrs` ID and `ye2022stochastic` key to Obsidian. Its link is initially inert. Refuse one Markdown save after adding private commentary, then select **Save as new note**. The new link opened the default paper. After reload, its `itemNotes` response included the foreign passage and commentary. A conflicting Split edit followed by **Save a copy** also reproduced this. Both paths drop provenance (`knowledge_text_drafts.ts:82–92`, `split_pane_note.ts:151–154`, `knowledge_legacy_bridge.ts:241–244`). Preserve verified scope or persist explicit unresolved ownership so `knowledge_md_frontmatter.ts:83–105` and `local_api_core.ts:81–83` cannot infer ownership from text.

2. **Blocker — ordinary Split saves expose foreign notes.** Repeat the foreign export, reload, append commentary in Split Studio and save normally. The default paper's API response went from zero notes to one full private note, then back to zero after reload. The save result omits `source_scope` (`knowledge_legacy_bridge.ts:226–231,256`) and replaces the shared record (`main_workspace.ts:92`, `split_pane_note.ts:155–157`, `main_local_api.ts:23–24`). Use the same scoped projection for saves and loads.

3. **Blocker — browser restore loses intervening Knowledge edits.** In B preview a unified backup containing the current clips and notes. Once **Restore now** appears, append a paragraph to the exported note in A. Confirm B's storage contains it, then restore in B. The paragraph vanished after reload. The preview checks only Clipboard, samples other suites at confirmation and skips browser backup (`studio_vault.ts:79–84,355–373,397–410`). Capture affected revisions at preview and require fresh confirmation under the write lock if any changed.

4. **Blocker — inherited Word export overwrites saved work.** Open both windows first. In A export a quote to Word and type into its block. Verify both in B's storage. Export another quote from B. Reload erased A's block and typing. Denying writes to `folio_word_doc_v8` also produced an append success message. Serialize writes, merge against current storage, reject stale edits and check persistence before announcing success (`main_clip_stack.ts:488–492`, `app_state.ts:91–103`, `office_word_pane.ts:333–339`).

5. **Major — deleted notes remain readable.** Load a linked note in B, create another in A and delete the original in A. B's storage reflected deletion, yet `itemNotes` still returned its body after 1.5 seconds until reload. Read current records per request or invalidate mirrors on writes and storage events (`main_knowledge_sync.ts:141–155`, `knowledge_state.ts:216–222`, `main_local_api.ts:23–24`).

6. **Major — legacy jumps accept conflicting sources.** A v1 clip lacking a library ID, with `doc-fsrs` and key `foreign2022source`, opened the default paper despite mismatched metadata. Require verified ownership for the icon and G shortcut, offering resolution when unknown (`clip_stack_list.ts:99,210,324–327`, `main_clip_stack.ts:400–404,529–534,548`).

7. **Major — inherited camera table loss.** Crop page 1 of `doc-fsrs` and copy tabulated text for Excel. Two clipboard rows became one history line without paper or page after reload. Send the actual rows through scoped Reader table capture (`qiqqa_reader_epub.ts:143–150,256–259`, `main_clip_stack.ts:267–278`, `clip_stack_core.ts:216–225`).

8. **Minor — Reader test race.** Two of six traced retries selected detached spans, producing empty selections. Querying, selecting and dispatching in one page evaluation passed six of six. Update `../e2e/clipboard_reader.spec.ts:19–33,56–61`.

## Verification and limits

Serial Node 22 checks passed 104/104. Six production Chrome specs across Mateo and Arthur passed 77/78 with the race above. Additional probes passed Reader opt-out, refusal and retry, concurrent capture without Web Locks (20/20), case-sensitive deduplication, mixed sources, undo, rename, manual and automatic literature refresh, protected edits, stale clipboard rejection, exact desktop pre-restore backup, refusal, rollback and successful restore with capture disabled.

Used isolated Windows Chrome contexts, simulated clipboard and mocked desktop IPC including the actual API request listener. External requests were blocked. Reviewed native backup code. No native execution, live HTTP authentication, physical clipboard, real library, rebuild or full CI run.
