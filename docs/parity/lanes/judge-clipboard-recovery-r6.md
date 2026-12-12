# Clipboard recovery, independent review 6

**Fail** for PR #56 at `166377a` against `51ef470`. Four blockers remain. Passing requires zero blockers and at least 9.5 in every category.

| Category | Overall | Knowledge | Office |
|---|---:|---:|---:|
| A Correctness | 7.8 | 8.4 | 7.8 |
| B Parity | 8.3 | 8.8 | 8.3 |
| C Guardrails and security | 7.2 | 7.5 | 8.5 |
| D Data safety and sync | 6.5 | 7.6 | 6.5 |
| E UX and accessibility | 8.6 | 9.0 | 8.7 |
| F Code quality and tests | 8.5 | 9.1 | 8.6 |

## Findings

Paths are relative to `apps/desktop/src`.

1. **Blocker — an Office draft triggers full replacement.** Refuse a Word edit, download the draft and load that exact JSON through Ctrl+Alt+B in a peer window. Restore verified the checksum and attempted to remove Clipboard Stack, Focus and Knowledge. I intercepted removal before any data was deleted. The one-entry download is a regular suite bundle (`office_file.ts:178–182`). The browser accepts it, skips backup and removes absent suites (`studio_vault.ts:82,267–273,443`, `studio_vault_core.ts:218–225`). Give drafts a distinct format and restore only the named destination. Preserve unrelated suites and check the destination revision.

2. **Blocker — promoting a Notion memo exposes foreign notes.** Capture `peer-B/doc-fsrs` with key `ye2022stochastic`, choose Obsidian format, append to a new Notion row, then use Peek, add private commentary and click To Vault. The default paper link became active. After reload, its `itemNotes` response included the entire foreign passage and commentary. Direct Obsidian export returned zero notes. Record scope on the memo and carry it through preview and promotion. Mark uncertain sources explicitly unresolved (`knowledge_clip_targets.ts:147–165`, `knowledge_notion_views.ts:365–370`, `knowledge_notion_peek.ts:94–121`, `local_api_core.ts:81–83`).

3. **Blocker — silently dropped writes lose captures, privacy choices and drafts.** Using the Office tests’ fault model, make `Storage.prototype.setItem` return without writing just `folio_clip_pending/*` or just `folio_clip_stack_v1`. Both runs acknowledged a cancelable clip, then left zero saved rows, pending copies or retries. Dropping the stack write while disabling capture cleared the pause. A private copy persisted after reload. Dropping one Knowledge save lost a typed paragraph without recovery. Verify exact bytes before acknowledging or clearing any fallback, latch or draft (`local_store.ts:87–89`, `clip_stack_store.ts:161,264–277,296–305`, `clip_stack_settings.ts:63–69`, `knowledge_state.ts:136–144`, `knowledge_text_drafts.ts:114–119`).

4. **Blocker — Office binds and rewrites the wrong source.** The foreign clip above, attributed to Smith (2020), rendered as Ye et al. (2022) in Writer Pro with a local reference. Export a bulleted foreign quote containing `jane@ye2022stochastic.org` and `@ye2022stochastic.v2` to both editors. Rename the local paper in Sniffer to `ye2022learning`. Word rewrote both literal strings. Both editors rewrote the foreign citation. Preserve verified source identities and rewrite only owned citation spans (`main_clip_stack.ts:477–492`, `office_writer_core.ts:444,464–472`, `main_shortcuts.ts:27–43`, `research_bus.ts:226–234`).

5. **Major — quantitative text changes meaning.** Plain joined → Word saved `> 5 mg/L` as a quote containing `5 mg/L` and `- 3.15` as a positive bullet. Sheet rows displayed a page 3 excerpt `=SUM(C2:C2)` as `3` after Apply on another cell. Parse only markup the chosen format generated and mark imported evidence as literal (`main_clip_stack.ts:389–395`, `main_actions.ts:542–543`, `office_models.ts:141–150`).

6. **Major — a delayed Word edit aborts desktop hydration.** While initial import waits for the writer, save Word in a peer. The stale reservation throws and prevents unrelated Knowledge and Clipboard imports. Two other assertions expect vault precedence over existing Office files, which the new guard reverses. Recompute the reservations for unaffected imports and test the intended precedence and recovery copy (`studio_vault_sync.ts:124–155`, `../tests/unit/studio_vault_sync.test.ts:71,125,301`).

7. **Major — Cancel still restores.** Delay desktop `read_suite_backup` after Restore now, click the enabled Cancel and let the read finish. The confirmation vanished, but the old stack was saved and the window reloaded. Cancel the outstanding request before applying or disable dismissal once committed (`studio_vault_backups.ts:222–226,236–253`).

## Verification and limits

Serial Node 22 passed 105/108. Production Chrome passed 49/49 selected Knowledge, Office, Reader and recovery cases at 1280×800. Round five’s direct recovery, Split, stale preview, Word peer writes, legacy jump and camera checks passed. Simulating a missing note in the read view cleared the next API response. Additional probes confirmed exact pre-restore bytes, refusal, stale peer rejection, successful restore with capture disabled and escaped markup.

Used the supplied production snapshot, isolated profiles, synthetic copies, mocked desktop IPC and the actual local API listener. Reviewed native backup code. No physical clipboard, external requests, live library, native execution, build or full CI.
